import { validate } from "./sim.js";
import { separateLegacyLinks } from "./migration.js";

const format = "transport-empire/1";
const primary = ["auto", "1", "2", "3"];
const slots = [...primary, ...primary.map((slot) => slot + ".bak")];
const store = "games";

// FNV-1a detects accidental changes during transfer. It is not authentication.
// Imported state must still pass all simulation invariants.
function checksum(game) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(JSON.stringify(game))) {
    hash = Math.imul(hash ^ byte, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function encode(game) {
  validate(game);
  return JSON.stringify({ format, checksum: checksum(game), game });
}

export function decode(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("Не удалось прочитать файл сохранения");
  }
  if (file?.format !== format) throw new Error("Неизвестный формат сохранения");
  if (file.checksum !== checksum(file.game))
    throw new Error("Нарушена целостность сохранения");
  try {
    const original = validate(file.game);
    // Expanded maps were introduced after shared centreline migration.
    if (original.size !== undefined || original.scenario !== undefined)
      return original;
    const migrated = separateLegacyLinks(original);
    return migrated === original ? original : validate(migrated);
  } catch {
    throw new Error("Состояние игры повреждено или несовместимо");
  }
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("transport-empire-genesis", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(store, { keyPath: "slot" });
    request.onerror = () => reject(new Error("Хранилище браузера недоступно"));
    request.onsuccess = () => resolve(request.result);
  });
}

// Resolve only after commit, including both the backup and primary writes.
async function transaction(mode, start) {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      tx.onabort = () =>
        reject(
          new Error("Операция отменена. Проверьте свободное место в браузере"),
        );
      const request = start(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
    });
  } finally {
    db.close();
  }
}

function readable(record) {
  if (!record) return false;
  try {
    decode(record.data);
    return true;
  } catch {
    return false;
  }
}

export async function save(slot, game) {
  if (!primary.includes(slot))
    throw new Error("Этот слот недоступен для записи");
  // Capture before the first await so the game can keep running during a save.
  const data = encode(game);
  await transaction("readwrite", (storage) => {
    const previous = storage.get(slot);
    previous.onsuccess = () => {
      // If the previous save is corrupt, retain the last good backup.
      if (readable(previous.result))
        storage.put({ slot: slot + ".bak", data: previous.result.data });
      storage.put({ slot, data });
    };
    return previous;
  });
}

export async function load(slot) {
  if (!slots.includes(slot)) throw new Error("Неизвестный слот");
  const record = await transaction("readonly", (storage) => storage.get(slot));
  if (!record) throw new Error("Слот пуст");
  return decode(record.data);
}

export async function list() {
  const records = await transaction("readonly", (storage) => storage.getAll());
  const entries = [];
  for (const slot of slots) {
    const record = records.find((r) => r.slot === slot);
    if (!record) continue;
    try {
      const { seed, tick, balance } = decode(record.data);
      entries.push({ slot, seed, tick, balance });
    } catch {
      // A broken slot should not hide working saves or their backups.
    }
  }
  return entries;
}
