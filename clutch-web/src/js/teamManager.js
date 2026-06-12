import db from "./database";
import { showToast } from "./ui_utils";
import { getCurrentUserId } from "./session";

const DEFAULT_TEAM = {
  name: "Varsayılan Takım",
  category: "Genel",
  season: "2024-2025",
  color: "#ff6b00",
  icon: "🏀",
};

const TEAM_DATA_STORES = [
  "players",
  "matches",
  "events",
  "calendar",
  "playbook",
  "videos",
  "drills",
  "bireysel",
  "handouts",
  "trainings",
];

export function getActiveTeamId() {
  const active = Number(window.activeTeamId);
  if (Number.isFinite(active) && active > 0) return active;
  const saved = Number(localStorage.getItem("activeTeamId"));
  return Number.isFinite(saved) && saved > 0 ? saved : 1;
}

export async function ensureTeamSystem() {
  if (!db) return;
  const ownerId = getCurrentUserId();
  if (!ownerId) return;
  const unownedTeams = await db.teams.where("ownerId").equals(0).toArray();
  if (unownedTeams.length) {
    await db.teams.bulkPut(unownedTeams.map((team) => ({ ...team, ownerId })));
  }
  let teams = await db.teams.where("ownerId").equals(ownerId).toArray();
  if (teams.length === 0) {
    const [allTeams, users] = await Promise.all([
      db.teams.toArray(),
      db.users.toArray(),
    ]);
    const validUserIds = new Set(users.map((user) => Number(user.id)));
    const orphanedTeams = allTeams.filter(
      (team) =>
        !team.ownerId || !validUserIds.has(Number(team.ownerId)),
    );
    const recoverableTeams =
      orphanedTeams.length > 0
        ? orphanedTeams
        : users.length === 1
          ? allTeams
          : [];

    if (recoverableTeams.length > 0) {
      await db.teams.bulkPut(
        recoverableTeams.map((team) => ({ ...team, ownerId })),
      );
      teams = await db.teams.where("ownerId").equals(ownerId).toArray();
    }
  }
  if (teams.length === 0) {
    await db.teams.add({
      ...DEFAULT_TEAM,
      ownerId,
      createdAt: new Date().toISOString(),
    });
    teams = await db.teams.where("ownerId").equals(ownerId).toArray();
  }

  window.activeTeamId = getActiveTeamId();
  if (!teams.some((t) => t.id === window.activeTeamId)) {
    window.activeTeamId = teams[0].id;
    localStorage.setItem("activeTeamId", String(window.activeTeamId));
  }

  await backfillMissingTeamIds(
    window.activeTeamId,
    teams.map((t) => t.id),
  );
  await renderTeamSelector();
}

async function backfillMissingTeamIds(defaultTeamId = 1, teamIds = [1]) {
  const validTeamIds = new Set(teamIds.map(Number));
  for (const storeName of TEAM_DATA_STORES) {
    if (!db[storeName]) continue;
    await db[storeName]
      .toCollection()
      .modify((item) => {
        if (!item.teamId || !validTeamIds.has(Number(item.teamId)))
          item.teamId = defaultTeamId;
      })
      .catch(() => {});
  }
}

export async function getActiveTeam() {
  await ensureTeamSystem();
  const ownerId = getCurrentUserId();
  const team = await db.teams.get(window.activeTeamId);
  return team?.ownerId === ownerId ? team : null;
}

export async function getTeamItems(tableName) {
  if (!db[tableName]) return [];
  await ensureTeamSystem();
  return await db[tableName]
    .where("teamId")
    .equals(window.activeTeamId)
    .toArray();
}

export async function renderTeamSelector() {
  const selector = document.getElementById("teamSelectorCurrent");
  const list = document.getElementById("teamSelectorList");
  if (!selector || !list || !db?.teams) return;

  const ownerId = getCurrentUserId();
  if (!ownerId) return;
  const teams = await db.teams.where("ownerId").equals(ownerId).toArray();
  const active = teams.find((t) => t.id === window.activeTeamId) || teams[0];
  if (!active) return;

  selector.innerHTML = `<span>${active.icon || "🏀"}</span><strong>${active.name}</strong>`;
  selector.style.borderColor = active.color || "var(--primary-orange)";

  list.innerHTML =
    teams
      .map(
        (t) => `
        <button type="button" class="team-selector-option ${t.id === window.activeTeamId ? "active" : ""}" onclick="window.setActiveTeam(${t.id})">
            <span>${t.icon || "🏀"}</span>
            <div>
                <strong>${t.name}</strong>
                <small>${t.category || "Kategori yok"} · ${t.season || "Sezon yok"}</small>
            </div>
        </button>
    `,
      )
      .join("") +
    `
        <button type="button" class="team-selector-option new" onclick="window.openTeamModal()">
            <span>+</span><strong>Yeni Takım</strong>
        </button>
    `;
}

export function toggleTeamDropdown() {
  const box = document.getElementById("teamSelectorDropdown");
  if (box) box.classList.toggle("open");
}

export async function setActiveTeam(id) {
  const team = await db.teams.get(Number(id));
  if (!team || team.ownerId !== getCurrentUserId()) return;
  window.activeTeamId = Number(id);
  localStorage.setItem("activeTeamId", String(window.activeTeamId));
  document.getElementById("teamSelectorDropdown")?.classList.remove("open");
  await renderTeamSelector();
  await renderTeamManager();

  const activeSection = document.querySelector(".section.active");
  const activeId = activeSection ? activeSection.id : "dashboard";
  if (window.switchTab) {
    const activeMenu = document.querySelector(
      `.menu-item[onclick*="'${activeId}'"]`,
    );
    window.switchTab(activeId, activeMenu);
  }
  showToast(`${team.name} aktif takım yapıldı.`);
}

export async function renderTeamManager() {
  const grid = document.getElementById("teamManagerGrid");
  if (!grid || !db?.teams) return;
  const ownerId = getCurrentUserId();
  if (!ownerId) return;
  const teams = await db.teams.where("ownerId").equals(ownerId).toArray();
  const players = await db.players.toArray();

  grid.innerHTML = teams
    .map((team) => {
      const count = players.filter((p) => (p.teamId || 1) === team.id).length;
      const active = team.id === window.activeTeamId;
      return `
            <div class="team-card" style="border-left-color:${team.color || "#ff6b00"}">
                <div class="team-card-head">
                    <div class="team-card-icon" style="background:${team.color || "#ff6b00"}22; color:${team.color || "#ff6b00"}">${team.icon || "🏀"}</div>
                    <div>
                        <h3>${team.name}</h3>
                        <p>${team.category || "Kategori yok"} · ${team.season || "Sezon yok"}</p>
                    </div>
                </div>
                <div class="team-card-meta">
                    <span>Oyuncu</span><strong>${count}</strong>
                </div>
                <div class="team-card-actions">
                    ${
                      active
                        ? '<button class="btn" disabled>✅ Aktif Takım</button>'
                        : `<button class="btn primary" onclick="window.setActiveTeam(${team.id})">Aktif Yap</button>`
                    }
                    <button class="btn" onclick="window.openTeamModal(${team.id})">✏️ Düzenle</button>
                    <button class="btn" style="color:var(--danger);border-color:rgba(252,92,101,.3);" onclick="window.deleteTeam(${team.id})">🗑️ Sil</button>
                </div>
            </div>
        `;
    })
    .join("");
}

export async function openTeamModal(id = null) {
  const modal = document.getElementById("teamModal");
  if (!modal) return;
  const candidate = id ? await db.teams.get(Number(id)) : null;
  const team = candidate?.ownerId === getCurrentUserId() ? candidate : null;
  document.getElementById("teamModalTitle").innerText = team
    ? "Takımı Düzenle"
    : "Yeni Takım Oluştur";
  document.getElementById("teamEditId").value = team?.id || "";
  document.getElementById("teamNameInput").value = team?.name || "";
  document.getElementById("teamCategoryInput").value = team?.category || "U-12";
  document.getElementById("teamSeasonInput").value =
    team?.season || getDefaultSeason();
  document.getElementById("teamColorInput").value = team?.color || "#ff6b00";
  document.getElementById("teamIconInput").value = team?.icon || "🏀";
  updateTeamPickerStates();
  modal.style.display = "flex";
}

export function closeTeamModal() {
  const modal = document.getElementById("teamModal");
  if (modal) modal.style.display = "none";
}

export function selectTeamColor(color) {
  document.getElementById("teamColorInput").value = color;
  updateTeamPickerStates();
}

export function selectTeamIcon(icon) {
  document.getElementById("teamIconInput").value = icon;
  updateTeamPickerStates();
}

function updateTeamPickerStates() {
  const color = document.getElementById("teamColorInput")?.value;
  const icon = document.getElementById("teamIconInput")?.value;
  document
    .querySelectorAll("[data-team-color]")
    .forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.teamColor === color),
    );
  document
    .querySelectorAll("[data-team-icon]")
    .forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.teamIcon === icon),
    );
}

export async function saveTeam() {
  const id = Number(document.getElementById("teamEditId")?.value || 0);
  const name = document.getElementById("teamNameInput")?.value.trim();
  const category = document.getElementById("teamCategoryInput")?.value;
  const season = document.getElementById("teamSeasonInput")?.value.trim();
  const color = document.getElementById("teamColorInput")?.value;
  const icon = document.getElementById("teamIconInput")?.value;

  if (!name) return showToast("Takım adı gerekli.");
  const ownerId = getCurrentUserId();
  if (!ownerId) return showToast("Önce giriş yapın.");
  const payload = { name, category, season, color, icon, ownerId };

  if (id) {
    await db.teams.update(id, payload);
    showToast("Takım güncellendi.");
  } else {
    const newId = await db.teams.add({
      ...payload,
      createdAt: new Date().toISOString(),
    });
    await setActiveTeam(newId);
    showToast("Yeni takım oluşturuldu.");
  }

  closeTeamModal();
  await renderTeamSelector();
  await renderTeamManager();
}

export async function deleteTeam(id) {
  id = Number(id);
  const team = await db.teams.get(id);
  if (!team || team.ownerId !== getCurrentUserId()) return;
  if (id === window.activeTeamId)
    return showToast(
      "Aktif takımı silemezsiniz. Önce başka bir takımı aktif yapın.",
    );
  if (!confirm("Bu takımı ve ona bağlı kayıtları silmek istiyor musunuz?"))
    return;

  for (const storeName of TEAM_DATA_STORES) {
    if (!db[storeName]) continue;
    const rows = await db[storeName]
      .where("teamId")
      .equals(id)
      .primaryKeys()
      .catch(() => []);
    if (rows.length) await db[storeName].bulkDelete(rows);
  }
  await db.teams.delete(id);
  await renderTeamSelector();
  await renderTeamManager();
  showToast("Takım silindi.");
}

function getDefaultSeason() {
  const now = new Date();
  const year = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return `${year}-${year + 1}`;
}
