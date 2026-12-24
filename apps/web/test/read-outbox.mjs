export function readOutbox(page, { user, workspace }) {
  const key = ["mise", user.id, workspace.id];
  if (workspace.role === "MEMBER") key.push(workspace.membershipId);
  return page.evaluate(
    (name) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = () => request.transaction.abort();
        request.onsuccess = () => {
          const db = request.result;
          const rows = db.transaction("outbox").objectStore("outbox").getAll();
          rows.onsuccess = () => resolve(rows.result);
          rows.onerror = () => reject(rows.error);
          db.close();
        };
      }),
    key.join(":"),
  );
}
