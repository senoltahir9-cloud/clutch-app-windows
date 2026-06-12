import Dexie from "dexie";
import "dexie-export-import";

let db;

try {
  db = new Dexie("EliteAppDB_v1");

  db.version(13).stores({
    players:
      "++id, name, pos, stars, stats, height, weight, wingspan, shoeSize",
    events: "++id, dateStr, title, category",
    playbook: "++id, title, category, videoPath",
    matches: "++id, teamName, generation, gender, opponent, date, score",
    pdfLibrary: "++id, fileName, fileType",
    coachNotes: "id",
    bireysel: "++id, name",
    trainings: "++id, type, note, date, season, attendance",
    drills: "++id, title, category",
    handouts: "++id, opponentName, category, date",
    users: "++id, &email, name, passwordHash, createdAt",
    profile: "id",
  });

  db.version(14)
    .stores({
      teams: "++id, name, category, season, color, icon, createdAt",
      players:
        "++id, teamId, name, pos, stars, stats, height, weight, wingspan, shoeSize",
      events: "++id, teamId, dateStr, title, category",
      calendar: "++id, teamId, dateStr, title, category",
      playbook: "++id, teamId, title, category, videoPath",
      videos: "++id, teamId, title, category",
      matches:
        "++id, teamId, teamName, generation, gender, opponent, date, score",
      pdfLibrary: "++id, fileName, fileType",
      coachNotes: "id",
      bireysel: "++id, teamId, name",
      trainings: "++id, teamId, type, note, date, season, attendance",
      drills: "++id, teamId, title, category",
      handouts: "++id, teamId, opponentName, category, date",
      users: "++id, &email, name, passwordHash, createdAt",
      profile: "id",
    })
    .upgrade(async (tx) => {
      const teamTables = [
        "players",
        "events",
        "calendar",
        "playbook",
        "videos",
        "matches",
        "bireysel",
        "trainings",
        "drills",
        "handouts",
      ];
      await tx
        .table("teams")
        .add({
          name: "Varsayılan Takım",
          category: "Genel",
          season: "2024-2025",
          color: "#ff6b00",
          icon: "🏀",
          createdAt: new Date().toISOString(),
        })
        .catch(() => {});
      for (const tableName of teamTables) {
        if (tx.db.tables.some((t) => t.name === tableName)) {
          await tx
            .table(tableName)
            .toCollection()
            .modify((record) => {
              if (!record.teamId) record.teamId = 1;
            });
        }
      }
    });

  db.version(15)
    .stores({
      teams: "++id, ownerId, name, category, season, color, icon, createdAt",
      players:
        "++id, teamId, name, pos, stars, stats, height, weight, wingspan, shoeSize",
      events: "++id, teamId, dateStr, title, category",
      calendar: "++id, teamId, dateStr, title, category",
      playbook: "++id, teamId, title, category, videoPath",
      videos: "++id, teamId, title, category",
      matches:
        "++id, teamId, teamName, generation, gender, opponent, date, score",
      pdfLibrary: "++id, ownerId, fileName, fileType",
      coachNotes: "id, ownerId",
      bireysel: "++id, teamId, name",
      trainings: "++id, teamId, type, note, date, season, attendance",
      drills: "++id, teamId, title, category",
      handouts: "++id, teamId, opponentName, category, date",
      users: "++id, &email, name, passwordHash, createdAt",
      profile: "id, ownerId",
    })
    .upgrade(async (tx) => {
      const firstUser = await tx.table("users").orderBy("id").first();
      const legacyOwnerId = firstUser?.id || 0;
      await tx
        .table("teams")
        .toCollection()
        .modify((team) => {
          if (!team.ownerId) team.ownerId = legacyOwnerId;
        });
      for (const tableName of ["pdfLibrary", "coachNotes", "profile"]) {
        await tx
          .table(tableName)
          .toCollection()
          .modify((record) => {
            if (!record.ownerId) record.ownerId = legacyOwnerId;
          });
      }
    });

  // iPad Safari HTTP üzerinden IndexedDB'yi test et
  db.open()
    .then(() => {
      console.log("[DB] ✅ Dexie veritabanı başarıyla açıldı.");
    })
    .catch((err) => {
      console.error("[DB] ❌ Dexie açma hatası:", err);
      // iPad Safari'de HTTP üzerinden IndexedDB sorunlu olabilir
      if (err.name === "SecurityError" || err.message.includes("security")) {
        console.error(
          "[DB] ⚠️ iPad Safari HTTP üzerinden güvenlik hatası. HTTPS kullanmayı deneyin.",
        );
        alert(
          'iPad Safari üzerinden güvenli olmayan bağlantı (HTTP) ile veritabanına erişilemiyor. Lütfen HTTPS kullanın veya Safari ayarlarından "Cross-Site Tracking" seçeneğini kapatın.',
        );
      }
    });
} catch (e) {
  console.error("[DB] ❌ Dexie oluşturma hatası:", e);
  db = null;
}

export default db;
