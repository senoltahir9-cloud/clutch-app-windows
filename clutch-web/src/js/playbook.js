import db from "./database";
import { showToast } from "./ui_utils";
import { getTeamItems, getActiveTeamId } from "./teamManager";

let currentPlaybookFilter = "Tümü";
let pendingPlaybookFiles = [];
window._playbookBlobUrls = new Map();
window._playbookObserver = null;

export function cleanupPlaybookMemory() {
  if (window._playbookBlobUrls && window._playbookBlobUrls.size > 0) {
    window._playbookBlobUrls.forEach((url) => {
      URL.revokeObjectURL(url);
    });
    window._playbookBlobUrls.clear();
  }
  if (window._playbookObserver) {
    window._playbookObserver.disconnect();
    window._playbookObserver = null;
  }
}

export async function renderPlaybook() {
  const list = document.getElementById("playbookList");
  if (!list) return;
  list.innerHTML = "";

  cleanupPlaybookMemory();

  try {
    let items = await getTeamItems("playbook");

    if (currentPlaybookFilter !== "Tümü") {
      items = items.filter((item) => item.category === currentPlaybookFilter);
    }

    if (items.length === 0) {
      list.innerHTML = `<div style='color:var(--text-muted); width:100%; grid-column: 1 / -1; text-align:center; padding:40px; border:2px dashed #333; border-radius:12px;'>Bu kategoride henüz video yok.</div>`;
      return;
    }

    window._playbookObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const videoEl = entry.target;
            const videoId = parseInt(videoEl.dataset.playbookId);
            const hasBlob = videoEl.dataset.hasBlob === "true";

            if (hasBlob && !window._playbookBlobUrls.has(videoId)) {
              db.playbook.get(videoId).then((item) => {
                if (item && item.videoBlob) {
                  const blobUrl = URL.createObjectURL(item.videoBlob);
                  window._playbookBlobUrls.set(videoId, blobUrl);
                  videoEl.src = blobUrl;
                }
              });
            } else if (!hasBlob && videoEl.dataset.videoPath) {
              videoEl.src = videoEl.dataset.videoPath;
            }
            window._playbookObserver.unobserve(videoEl);
          }
        });
      },
      { rootMargin: "200px" },
    );

    const fragment = document.createDocumentFragment();

    items.forEach((item) => {
      const catTag =
        item.category && item.category !== "Kategorisiz Seçim"
          ? item.category
          : "Kategorisiz";
      const isDefault = item.isDefault === true;

      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = `
                <div style="display:flex; flex-direction: column; gap: 8px; margin-bottom:15px;">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <h3 style="margin:0; font-size:16px;">${item.title}</h3>
                        ${
                          isDefault
                            ? '<span style="font-size:11px; color:var(--accent); opacity:0.7;">📦 Varsayılan</span>'
                            : `<button class="btn" style="background:transparent; color:var(--danger); padding:0; font-size:13px;" onclick="window.deletePlaybookItem(${item.id})">Sil</button>`
                        }
                    </div>
                    <div><span class="tag highlight">${catTag}</span></div>
                </div>
            `;

      const video = document.createElement("video");
      video.style.cssText =
        "width:100%; height:200px; background:#000; border-radius:8px; outline:none;";
      video.controls = true;
      video.preload = "none";
      video.dataset.playbookId = item.id;
      video.dataset.hasBlob = item.videoBlob ? "true" : "false";
      if (item.videoPath) video.dataset.videoPath = item.videoPath;

      if (window._playbookBlobUrls.has(item.id)) {
        video.src = window._playbookBlobUrls.get(item.id);
      }

      card.appendChild(video);
      fragment.appendChild(card);
      window._playbookObserver.observe(video);
    });

    list.appendChild(fragment);
  } catch (error) {
    console.error("Playbook render hatası:", error);
  }
}

export function initPlaybookDropzone() {
  const dropZone = document.getElementById("playbookDropZone");
  const fileInput = document.getElementById("playbookVideoUpload");
  if (!dropZone) return;

  ["dragenter", "dragover"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      event.stopPropagation();
      dropZone.classList.add("drag-over");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      event.stopPropagation();
      dropZone.classList.remove("drag-over");
    });
  });

  dropZone.addEventListener("drop", (event) => {
    stagePlaybookFiles(event.dataTransfer?.files);
  });

  if (fileInput) {
    fileInput.multiple = true;
  }

  updatePendingPlaybookUI();
}

export function stagePlaybookFiles(fileList) {
  const files = Array.from(fileList || []).filter((file) =>
    file.type.startsWith("video/"),
  );
  if (files.length === 0) {
    showToast("Lütfen video dosyası bırakın.");
    return;
  }

  pendingPlaybookFiles = files;
  updatePendingPlaybookUI();
  showToast(`${files.length} video hazır. Kategoriyi seçip yükleyin.`);
}

function updatePendingPlaybookUI() {
  const panel = document.getElementById("playbookPendingPanel");
  const list = document.getElementById("playbookPendingList");
  const summary = document.getElementById("playbookDropSummary");
  if (!panel || !list || !summary) return;

  if (pendingPlaybookFiles.length === 0) {
    panel.style.display = "none";
    summary.innerText = "Videoları buraya sürükleyip bırakın veya dosya seçin.";
    list.innerHTML = "";
    return;
  }

  panel.style.display = "block";
  summary.innerText = `${pendingPlaybookFiles.length} video yüklenecek. Kategori seçip Kaydet'e basın.`;
  list.innerHTML = pendingPlaybookFiles
    .map(
      (file) => `
        <div class="playbook-pending-item">
            <span>🎬</span>
            <strong>${file.name}</strong>
            <small>${formatFileSize(file.size)}</small>
        </div>
    `,
    )
    .join("");
}

function formatFileSize(size) {
  if (!size) return "0 MB";
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export async function uploadPendingPlaybookVideos() {
  try {
    if (pendingPlaybookFiles.length === 0) {
      showToast("Önce video sürükleyip bırakın veya dosya seçin.");
      return;
    }

    const titleInput = document.getElementById("playbookVideoTitle");
    const title = titleInput.value.trim();
    const categoryInput = document.getElementById("playbookVideoCategory");
    const category = categoryInput.value;

    if (category === "Kategorisiz Seçim") {
      showToast("Lütfen video kategorisini seçin.");
      return;
    }

    const activeTeamId = getActiveTeamId();
    for (const file of pendingPlaybookFiles) {
      await db.playbook.add({
        teamId: activeTeamId,
        title:
          pendingPlaybookFiles.length === 1 && title
            ? title
            : file.name.replace(/\.[^/.]+$/, ""),
        category: category,
        videoBlob: file,
      });
    }

    showToast(
      `${pendingPlaybookFiles.length} video Playbook arşivine yüklendi!`,
    );
    pendingPlaybookFiles = [];
    updatePendingPlaybookUI();
    const fileInput = document.getElementById("playbookVideoUpload");
    if (fileInput) fileInput.value = "";
    titleInput.value = "";
    categoryInput.selectedIndex = 0;
    currentPlaybookFilter = "Tümü";
    document.querySelectorAll("#playbookFilters .btn").forEach((btn, index) => {
      btn.classList.toggle("active-tool", index === 0);
    });

    await renderPlaybook();
  } catch (error) {
    console.error("Video yükleme hatası:", error);
    showToast("Video yüklenirken hata oluştu.");
  }
}

export function handlePlaybookUpload(e) {
  stagePlaybookFiles(e.target.files);
}

export async function deletePlaybookItem(id) {
  if (confirm("Bu videoyu silmek istiyor musunuz?")) {
    if (window._playbookBlobUrls.has(id)) {
      URL.revokeObjectURL(window._playbookBlobUrls.get(id));
      window._playbookBlobUrls.delete(id);
    }
    await db.playbook.delete(id);
    showToast("Video silindi.");
    renderPlaybook();
  }
}

export function filterPlaybook(category, btnElement) {
  currentPlaybookFilter = category;
  document
    .querySelectorAll("#playbookFilters .btn")
    .forEach((btn) => btn.classList.remove("active-tool"));
  if (btnElement) btnElement.classList.add("active-tool");
  renderPlaybook();
}
