import { useEffect, useState } from 'react';

// Splits a list into pages. Use it like:
//   const paged = usePaged(list, 10, `${filter}|${search}`);
//   paged.rows        -> the items on the current page
//   <Pager {...paged} onChange={paged.setPage} />
// resetKey: when it changes (a new filter or search), the list goes back to page 1.
export default function usePaged(list, size = 10, resetKey = '') {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(page, pages); // the list can shrink (a reload, a new filter)
  useEffect(() => { setPage(1); }, [resetKey]);
  const rows = list.slice((current - 1) * size, current * size);
  return { rows, page: current, pages, total: list.length, size, setPage };
}
