"""Delete the TEST students listed in a CSV file, with their photos, signatures and requests.

Put this file in the backend folder (next to serviceAccountKey.json), then run:
    python delete_test_students.py students-50-test.csv            # dry run: shows what would be deleted
    python delete_test_students.py students-50-test.csv --yes      # actually deletes

What gets deleted for each listed student:
  - the Registrar record (this includes the ID photo)
  - the saved signature (student_signatures)
  - their ID requests (requests with that studentNo)

Safety rules:
  - Only student numbers that appear in the CSV are touched.
  - A student who has an account (registered_students exists) is never deleted here. They are listed as skipped.
  - Audit log entries are kept, as the app's rules require.
"""
import csv
import re
import sys
from pathlib import Path

import firebase_admin
from firebase_admin import credentials, firestore


def norm(no: str) -> str:
    d = re.sub(r"\D", "", no or "")[:7]
    return f"{d[:2]}-{d[2:]}" if len(d) > 2 else d


args = [a for a in sys.argv[1:] if not a.startswith("--")]
apply = "--yes" in sys.argv
if not args:
    sys.exit("Usage: python delete_test_students.py <csv file> [--yes]")

nos = []
with open(args[0], newline="", encoding="utf-8-sig") as f:
    for row in csv.DictReader(f):
        no = norm(row.get("studentNo", ""))
        if re.fullmatch(r"\d{2}-\d{5}", no):
            nos.append(no)
nos = sorted(set(nos))

KEY = Path("serviceAccountKey.json")
if not KEY.exists():
    sys.exit("serviceAccountKey.json not found. Run this from the backend folder.")
if not firebase_admin._apps:
    firebase_admin.initialize_app(credentials.Certificate(str(KEY)))
db = firestore.client()

registered = {d.id for d in db.collection("registered_students").stream()}
to_delete, skipped, missing = [], [], []
for no in nos:
    snap = db.collection("registrar_students").document(no).get()
    if not snap.exists:
        missing.append(no)
    elif no in registered:
        skipped.append(no)
    else:
        name = (snap.to_dict() or {}).get("name", "")
        has_photo = bool((snap.to_dict() or {}).get("photo"))
        sig = db.collection("student_signatures").document(no).get().exists
        reqs = [r.id for r in db.collection("requests").where("studentNo", "==", no).stream()]
        to_delete.append((no, name, has_photo, sig, reqs))

print(f"Students in the CSV: {len(nos)}")
print(f"To delete ({len(to_delete)}):")
for no, name, has_photo, sig, reqs in to_delete:
    extras = []
    if has_photo: extras.append("photo")
    if sig: extras.append("signature")
    if reqs: extras.append(f"{len(reqs)} request(s)")
    print(f"  {no}  {name}  [{', '.join(extras) or 'nothing extra'}]")
print(f"Skipped, has an account ({len(skipped)}): {', '.join(skipped) or '-'}")
print(f"Not on the Registrar list ({len(missing)}): {', '.join(missing) or '-'}")

if not apply:
    print("\nDRY RUN. Nothing was deleted. Run again with --yes to delete the list above.")
    sys.exit(0)

deleted = 0
for no, _, _, sig, reqs in to_delete:
    batch = db.batch()
    batch.delete(db.collection("registrar_students").document(no))
    if sig:
        batch.delete(db.collection("student_signatures").document(no))
    for rid in reqs:
        batch.delete(db.collection("requests").document(rid))
    batch.commit()
    deleted += 1
print(f"\nDeleted {deleted} students with their photos, signatures and requests.")
