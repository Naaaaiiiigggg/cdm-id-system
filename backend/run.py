# backend/run.py
import threading
import time
import webbrowser

import uvicorn

DOCS_URL = "http://127.0.0.1:8000/docs"


def open_docs():
    time.sleep(1.5)  # give the server a moment to start
    webbrowser.open(DOCS_URL)


if __name__ == "__main__":
    threading.Thread(target=open_docs, daemon=True).start()
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)