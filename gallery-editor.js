"use strict";

(async function () {
  const editor = document.getElementById("galleryEditor");
  const input = document.getElementById("galleryFiles");
  const grid = document.getElementById("galleryGrid");
  const notice = document.getElementById("galleryNotice");
  editor.hidden = false;

  try {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("agung-portfolio-gallery", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("photos", { keyPath: "id", autoIncrement: true });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    function store(mode, operation) {
      return new Promise((resolve, reject) => {
        const transaction = db.transaction("photos", mode);
        const request = operation(transaction.objectStore("photos"));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error || new Error("Photo storage is unavailable."));
        transaction.onerror = () => reject(transaction.error);
      });
    }
    const validTypes = ["image/jpeg","image/png","image/webp","image/gif"];
    function display(record) {
      const figure = document.createElement("figure");
      figure.className = "gallery-card";
      const url = URL.createObjectURL(record.blob);
      const link = document.createElement("a");
      link.href = url;
      link.dataset.image = "";
      link.dataset.caption = record.name;
      link.setAttribute("aria-label", "Enlarge " + record.name);
      const image = document.createElement("img");
      image.alt = record.name;
      image.src = url;
      image.loading = "lazy";
      link.append(image);
      const caption = document.createElement("figcaption");
      caption.textContent = record.name;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-local";
      remove.textContent = "Remove local photo";
      remove.addEventListener("click", async () => {
        try {
          await store("readwrite", photos => photos.delete(record.id));
          URL.revokeObjectURL(url);
          figure.remove();
          notice.textContent = "Photo removed from this browser.";
        } catch { notice.textContent = "This photo could not be removed."; }
      });
      figure.append(link, caption, remove);
      grid.append(figure);
    }
    const existing = await store("readonly", photos => photos.getAll());
    existing.forEach(display);
    async function add(files) {
      let count = 0, failed = 0;
      for (const file of files) {
        if (!validTypes.includes(file.type)) { failed++; continue; }
        try {
          const record = { blob: file, name: file.name };
          record.id = await store("readwrite", photos => photos.add(record));
          display(record);
          count++;
        } catch { failed++; }
      }
      notice.textContent = count + " added to this browser." + (failed ? " " + failed + " could not be added." : "");
    }
    input.addEventListener("change", () => { const files = [...input.files]; input.value = ""; add(files); });
    editor.addEventListener("dragover", event => { event.preventDefault(); editor.classList.add("drag"); });
    editor.addEventListener("dragleave", () => editor.classList.remove("drag"));
    editor.addEventListener("drop", event => {
      event.preventDefault();
      editor.classList.remove("drag");
      add([...event.dataTransfer.files]);
    });
  } catch {
    input.disabled = true;
    notice.textContent = "Local photo storage is unavailable in this browser.";
  }
})();
