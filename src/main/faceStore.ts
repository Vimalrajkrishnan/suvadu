import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { app } from 'electron';
import {
  DetectedFaceInput,
  FaceBox,
  FaceOverlay,
  FacesSnapshot,
  PersonSummary,
  SimilarPersonSuggestion,
} from '../shared/types';

// Euclidean distance threshold for ResNet-34 128-D face descriptors.
// Same person is typically 0.30-0.50; different people are typically 0.60-0.90+.
const MATCH_THRESHOLD = 0.50;
// Wider threshold for interactive "Same or different person?" review suggestions
const SUGGESTION_MAX_DIST = 0.72;

interface StoredFace {
  id: string;
  photoId: string;
  personId: string | null;
  box: FaceBox;
  score: number;
  descriptor: number[];
}

interface StoredPerson {
  id: string;
  name: string;
  coverFaceId: string | null;
  isHidden: boolean;
  dob?: string;
  createdAt: number;
}

interface PersistedFaces {
  version: 2;
  people: StoredPerson[];
  faces: StoredFace[];
  scannedPhotoIds: string[];
  dismissedPairs?: string[];
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function makeId(prefix: string): string {
  return `${prefix}${crypto.randomBytes(6).toString('hex')}`;
}

function roundDescriptor(vec: number[]): number[] {
  return vec.map((v) => Math.round(v * 10000) / 10000);
}

function euclideanDistance(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function computeCentroid(faces: StoredFace[]): number[] | null {
  if (faces.length === 0) return null;
  const dim = faces[0].descriptor.length;
  const acc = new Array<number>(dim).fill(0);
  for (const f of faces) {
    for (let i = 0; i < dim; i++) {
      acc[i] += f.descriptor[i] || 0;
    }
  }
  const inv = 1 / faces.length;
  for (let i = 0; i < dim; i++) {
    acc[i] *= inv;
  }
  return acc;
}

class FaceStore {
  private storePath = '';
  private faceThumbsDir = '';
  private peopleMap = new Map<string, StoredPerson>();
  private facesMap = new Map<string, StoredFace>();
  private scannedSet = new Set<string>();
  private dismissedPairs = new Set<string>();
  private saveTimer: NodeJS.Timeout | null = null;
  private isDirty = false;
  private initialized = false;

  init(): void {
    if (this.initialized) return;
    const userData = app.getPath('userData');
    this.storePath = path.join(userData, 'faces-v2.json');
    this.faceThumbsDir = path.join(userData, 'face-thumbs');
    if (!fs.existsSync(this.faceThumbsDir)) {
      fs.mkdirSync(this.faceThumbsDir, { recursive: true });
    }
    this.loadFromDisk();
    this.initialized = true;
  }

  getFaceThumbPath(faceId: string): string {
    this.init();
    return path.join(this.faceThumbsDir, `${faceId}.jpg`);
  }

  private deleteFaceThumbFile(faceId: string): void {
    const p = this.getFaceThumbPath(faceId);
    fs.promises.unlink(p).catch(() => {});
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.storePath)) return;
    try {
      const raw = fs.readFileSync(this.storePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedFaces>;
      this.peopleMap.clear();
      this.facesMap.clear();
      this.scannedSet.clear();
      this.dismissedPairs.clear();

      if (Array.isArray(parsed.people)) {
        for (const p of parsed.people) {
          if (p && p.id) this.peopleMap.set(p.id, p);
        }
      }
      if (Array.isArray(parsed.faces)) {
        for (const f of parsed.faces) {
          if (f && f.id && f.photoId && Array.isArray(f.descriptor)) {
            this.facesMap.set(f.id, f);
          }
        }
      }
      if (Array.isArray(parsed.scannedPhotoIds)) {
        for (const pid of parsed.scannedPhotoIds) {
          if (pid) this.scannedSet.add(pid);
        }
      }
      if (Array.isArray(parsed.dismissedPairs)) {
        for (const pk of parsed.dismissedPairs) {
          if (typeof pk === 'string' && pk.includes('|')) {
            this.dismissedPairs.add(pk);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load faces-v2.json, starting fresh:', err);
    }
  }

  scheduleSave(immediate = false): void {
    this.isDirty = true;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (immediate) {
      this.flushSave();
    } else {
      this.saveTimer = setTimeout(() => this.flushSave(), 500);
    }
  }

  flushSave(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.isDirty || !this.storePath) return;
    try {
      const data: PersistedFaces = {
        version: 2,
        people: Array.from(this.peopleMap.values()),
        faces: Array.from(this.facesMap.values()),
        scannedPhotoIds: Array.from(this.scannedSet.values()),
        dismissedPairs: Array.from(this.dismissedPairs.values()),
      };
      const tmp = `${this.storePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
      fs.renameSync(tmp, this.storePath);
      this.isDirty = false;
    } catch (err) {
      console.error('Failed to save faces-v2.json:', err);
    }
  }

  private pruneEmptyPeople(): void {
    const usedIds = new Set<string>();
    for (const f of this.facesMap.values()) {
      if (f.personId) usedIds.add(f.personId);
    }
    for (const [id, person] of this.peopleMap.entries()) {
      if (!usedIds.has(id)) {
        this.peopleMap.delete(id);
      } else if (person.coverFaceId && !this.facesMap.has(person.coverFaceId)) {
        const replacement = Array.from(this.facesMap.values()).find(
          (f) => f.personId === id
        );
        person.coverFaceId = replacement ? replacement.id : null;
      }
    }
  }

  private findBestPersonMatch(descriptor: number[]): string | null {
    const grouped = new Map<string, StoredFace[]>();
    for (const f of this.facesMap.values()) {
      if (!f.personId) continue;
      const person = this.peopleMap.get(f.personId);
      if (!person || person.isHidden) continue;
      let list = grouped.get(f.personId);
      if (!list) {
        list = [];
        grouped.set(f.personId, list);
      }
      list.push(f);
    }

    let bestId: string | null = null;
    let bestDist = MATCH_THRESHOLD;

    for (const [personId, faces] of grouped.entries()) {
      const centroid = computeCentroid(faces);
      if (!centroid) continue;
      const dist = euclideanDistance(descriptor, centroid);
      if (dist <= bestDist) {
        bestDist = dist;
        bestId = personId;
      }
    }

    return bestId;
  }

  async savePhotoFaces(photoId: string, inputs: DetectedFaceInput[]): Promise<FacesSnapshot> {
    this.init();

    // Remove previous faces for this photo (in case of rescan)
    for (const [fid, f] of this.facesMap.entries()) {
      if (f.photoId === photoId) {
        this.facesMap.delete(fid);
        this.deleteFaceThumbFile(fid);
      }
    }

    for (const item of inputs) {
      if (!item || !Array.isArray(item.descriptor) || item.descriptor.length !== 128) {
        continue;
      }
      const faceId = makeId('f_');
      const descriptor = roundDescriptor(item.descriptor);

      let personId = this.findBestPersonMatch(descriptor);
      if (!personId) {
        personId = makeId('p_');
        this.peopleMap.set(personId, {
          id: personId,
          name: '',
          coverFaceId: faceId,
          isHidden: false,
          createdAt: Date.now(),
        });
      }

      const stored: StoredFace = {
        id: faceId,
        photoId,
        personId,
        box: item.box,
        score: Math.round(item.score * 1000) / 1000,
        descriptor,
      };
      this.facesMap.set(faceId, stored);

      // Save cropped face avatar thumbnail
      if (item.thumbBytes && item.thumbBytes.byteLength > 32) {
        const thumbPath = this.getFaceThumbPath(faceId);
        const tmp = `${thumbPath}.tmp`;
        fs.promises
          .writeFile(tmp, item.thumbBytes)
          .then(() => fs.promises.rename(tmp, thumbPath))
          .catch(() => {});
      }
    }

    this.scannedSet.add(photoId);
    this.pruneEmptyPeople();
    this.scheduleSave();
    return this.getSnapshot();
  }

  removePhotoFaces(photoId: string): void {
    this.init();
    let changed = false;
    if (this.scannedSet.delete(photoId)) changed = true;
    for (const [fid, f] of this.facesMap.entries()) {
      if (f.photoId === photoId) {
        this.facesMap.delete(fid);
        this.deleteFaceThumbFile(fid);
        changed = true;
      }
    }
    if (changed) {
      this.pruneEmptyPeople();
      this.scheduleSave();
    }
  }

  renamePerson(personId: string, name: string): FacesSnapshot {
    this.init();
    const person = this.peopleMap.get(personId);
    if (person) {
      person.name = name.trim();
      this.scheduleSave(true);
    }
    return this.getSnapshot();
  }

  mergePeople(targetPersonId: string, sourcePersonId: string): FacesSnapshot {
    this.init();
    if (targetPersonId === sourcePersonId) return this.getSnapshot();
    const target = this.peopleMap.get(targetPersonId);
    const source = this.peopleMap.get(sourcePersonId);
    if (!target || !source) return this.getSnapshot();

    for (const f of this.facesMap.values()) {
      if (f.personId === sourcePersonId) {
        f.personId = targetPersonId;
      }
    }
    if (!target.name && source.name) {
      target.name = source.name;
    }
    this.peopleMap.delete(sourcePersonId);
    // Clean up stale dismissed pairs referencing the deleted source person
    for (const pk of Array.from(this.dismissedPairs)) {
      if (pk.startsWith(`${sourcePersonId}|`) || pk.endsWith(`|${sourcePersonId}`)) {
        this.dismissedPairs.delete(pk);
      }
    }
    this.scheduleSave(true);
    return this.getSnapshot();
  }

  dismissSimilarPair(personA: string, personB: string): boolean {
    this.init();
    if (!personA || !personB || personA === personB) return false;
    this.dismissedPairs.add(pairKey(personA, personB));
    this.scheduleSave(true);
    return true;
  }

  getSimilarPeople(personId: string, limit = 16): SimilarPersonSuggestion[] {
    this.init();
    const targetPerson = this.peopleMap.get(personId);
    if (!targetPerson) return [];

    const facesByPerson = new Map<string, StoredFace[]>();
    for (const f of this.facesMap.values()) {
      if (!f.personId) continue;
      let list = facesByPerson.get(f.personId);
      if (!list) {
        list = [];
        facesByPerson.set(f.personId, list);
      }
      list.push(f);
    }

    const targetFaces = facesByPerson.get(personId);
    if (!targetFaces || targetFaces.length === 0) return [];
    const targetCentroid = computeCentroid(targetFaces);
    if (!targetCentroid) return [];

    const snap = this.getSnapshot();
    const summaryById = new Map(snap.people.map((p) => [p.id, p]));
    const suggestions: SimilarPersonSuggestion[] = [];

    for (const [otherId, otherFaces] of facesByPerson.entries()) {
      if (otherId === personId) continue;
      const otherPerson = this.peopleMap.get(otherId);
      if (!otherPerson || otherPerson.isHidden) continue;
      // Only auto-suggest unnamed clusters; named people are already confirmed by the user
      if (otherPerson.name && otherPerson.name.trim()) continue;
      if (this.dismissedPairs.has(pairKey(personId, otherId))) continue;
      const summary = summaryById.get(otherId);
      if (!summary) continue;

      const centroid = computeCentroid(otherFaces);
      if (!centroid) continue;
      const dist = euclideanDistance(targetCentroid, centroid);
      if (dist <= SUGGESTION_MAX_DIST) {
        // Convert distance (0.25..0.72) into a friendly 0..99% similarity indicator
        const matchPct = Math.max(
          1,
          Math.min(99, Math.round((1 - Math.max(0, dist - 0.2) / 0.85) * 100))
        );
        suggestions.push({
          person: summary,
          distance: Math.round(dist * 1000) / 1000,
          matchPct,
        });
      }
    }

    suggestions.sort((a, b) => a.distance - b.distance);
    return suggestions.slice(0, limit);
  }

  setPersonHidden(personId: string, hidden: boolean): FacesSnapshot {
    this.init();
    const person = this.peopleMap.get(personId);
    if (person) {
      person.isHidden = hidden;
      this.scheduleSave(true);
    }
    return this.getSnapshot();
  }

  setPersonCoverFace(personId: string, faceId: string): FacesSnapshot {
    this.init();
    const person = this.peopleMap.get(personId);
    const face = this.facesMap.get(faceId);
    if (person && face && face.personId === personId) {
      person.coverFaceId = faceId;
      this.scheduleSave(true);
    }
    return this.getSnapshot();
  }

  setPersonDob(personId: string, dob: string | null): FacesSnapshot {
    this.init();
    const person = this.peopleMap.get(personId);
    if (!person) return this.getSnapshot();
    const trimmed = dob ? dob.trim() : '';
    if (!trimmed) {
      delete person.dob;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      person.dob = trimmed;
    }
    this.scheduleSave(true);
    return this.getSnapshot();
  }

  assignFaceToPerson(
    faceId: string,
    personId: string | null,
    newPersonName?: string
  ): FacesSnapshot {
    this.init();
    const face = this.facesMap.get(faceId);
    if (!face) return this.getSnapshot();

    let nextPersonId = personId;
    if (!nextPersonId && newPersonName && newPersonName.trim()) {
      nextPersonId = makeId('p_');
      this.peopleMap.set(nextPersonId, {
        id: nextPersonId,
        name: newPersonName.trim(),
        coverFaceId: face.id,
        isHidden: false,
        createdAt: Date.now(),
      });
    } else if (!nextPersonId) {
      // Split into its own new unnamed cluster
      nextPersonId = makeId('p_');
      this.peopleMap.set(nextPersonId, {
        id: nextPersonId,
        name: '',
        coverFaceId: face.id,
        isHidden: false,
        createdAt: Date.now(),
      });
    }

    face.personId = nextPersonId;
    this.pruneEmptyPeople();
    this.scheduleSave(true);
    return this.getSnapshot();
  }

  resetAll(): FacesSnapshot {
    this.init();
    for (const fid of this.facesMap.keys()) {
      this.deleteFaceThumbFile(fid);
    }
    this.peopleMap.clear();
    this.facesMap.clear();
    this.scannedSet.clear();
    this.dismissedPairs.clear();
    this.scheduleSave(true);
    return this.getSnapshot();
  }

  getSnapshot(): FacesSnapshot {
    this.init();

    const personPhotoSets = new Map<string, Set<string>>();
    const personFaces = new Map<string, StoredFace[]>();
    const facesByPhoto: Record<string, FaceOverlay[]> = {};

    for (const f of this.facesMap.values()) {
      const person = f.personId ? this.peopleMap.get(f.personId) : undefined;
      const overlay: FaceOverlay = {
        id: f.id,
        photoId: f.photoId,
        personId: f.personId,
        personName: person?.name || '',
        box: f.box,
        score: f.score,
      };
      if (!facesByPhoto[f.photoId]) {
        facesByPhoto[f.photoId] = [];
      }
      facesByPhoto[f.photoId].push(overlay);

      if (f.personId && person) {
        let pset = personPhotoSets.get(f.personId);
        if (!pset) {
          pset = new Set();
          personPhotoSets.set(f.personId, pset);
        }
        pset.add(f.photoId);

        let flist = personFaces.get(f.personId);
        if (!flist) {
          flist = [];
          personFaces.set(f.personId, flist);
        }
        flist.push(f);
      }
    }

    const people: PersonSummary[] = Array.from(this.peopleMap.values())
      .map((p) => {
        const flist = personFaces.get(p.id) || [];
        const sortedFaces = [...flist].sort((a, b) => b.score - a.score);
        const cover =
          p.coverFaceId && this.facesMap.has(p.coverFaceId)
            ? p.coverFaceId
            : sortedFaces[0]?.id ?? null;
        return {
          id: p.id,
          name: p.name,
          coverFaceId: cover,
          photoCount: personPhotoSets.get(p.id)?.size ?? 0,
          faceCount: flist.length,
          isHidden: p.isHidden,
          sampleFaceIds: sortedFaces.slice(0, 4).map((f) => f.id),
          dob: p.dob,
          createdAt: p.createdAt,
        };
      })
      .filter((p) => p.faceCount > 0)
      .sort((a, b) => {
        // Named people first, then most photos, then alphabetical
        const aNamed = a.name ? 1 : 0;
        const bNamed = b.name ? 1 : 0;
        if (aNamed !== bNamed) return bNamed - aNamed;
        if (b.photoCount !== a.photoCount) return b.photoCount - a.photoCount;
        return (a.name || '').localeCompare(b.name || '');
      });

    return {
      people,
      facesByPhoto,
      scannedPhotoIds: Array.from(this.scannedSet.values()),
      totalFaces: this.facesMap.size,
    };
  }
}

export const faceStore = new FaceStore();
