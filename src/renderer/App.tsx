import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderPlus } from 'lucide-react';
import {
  AlbumRecord,
  FaceScanProgress,
  FacesSnapshot,
  GroupMode,
  PhotoRecord,
  ScanProgress,
  SmartAlbumRules,
  SortField,
  SortOrder,
  SystemPaths,
  TagScanProgress,
  TagsSnapshot,
} from '../shared/types';
import { baseName, calculateAgeAt, hasValidGps, isPathInFolder } from './utils';
import {
  matchesParsedSearch,
  matchesQuickChip,
  matchesSmartAlbumRules,
  parseSmartQuery,
  QuickChip,
} from './searchParser';
import { detectFacesInPhoto, ensureFaceModelsLoaded } from './faceEngine';
import { ensureVisionModelLoaded, tagPhotoOffline } from './visionEngine';
import { TitleBar } from './components/TitleBar';
import { Sidebar, SidebarFilter } from './components/Sidebar';
import { Toolbar } from './components/Toolbar';
import { MemoriesBanner } from './components/MemoriesBanner';
import { SimilarPeopleBanner } from './components/SimilarPeopleBanner';
import { PhotoGrid } from './components/PhotoGrid';
import { PhotoViewer } from './components/PhotoViewer';
import { PeopleView } from './components/PeopleView';
import { ExploreView } from './components/ExploreView';
import { CreateStudio } from './components/CreateStudio';
import { AlbumsView } from './components/AlbumsView';
import { DuplicatesView } from './components/DuplicatesView';
import { PhotoEditor } from './components/PhotoEditor';
import { StatusBar } from './components/StatusBar';

const MapView = React.lazy(() => import('./components/MapView'));

const EMPTY_FACES: FacesSnapshot = {
  people: [],
  facesByPhoto: {},
  scannedPhotoIds: [],
  totalFaces: 0,
};

const EMPTY_TAGS: TagsSnapshot = {
  tagsByPhoto: {},
  scannedPhotoIds: [],
};

export default function App() {
  const [watchedFolders, setWatchedFolders] = useState<string[]>([]);
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [facesSnap, setFacesSnap] = useState<FacesSnapshot>(EMPTY_FACES);
  const [tagsSnap, setTagsSnap] = useState<TagsSnapshot>(EMPTY_TAGS);
  const [albums, setAlbums] = useState<AlbumRecord[]>([]);
  const [systemPaths, setSystemPaths] = useState<SystemPaths | null>(null);

  const [filter, setFilter] = useState<SidebarFilter>({ type: 'all' });
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [quickChip, setQuickChip] = useState<QuickChip>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('dateTaken');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [groupMode, setGroupMode] = useState<GroupMode>('month');
  const [thumbSize, setThumbSize] = useState(168);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [viewerContextIds, setViewerContextIds] = useState<string[] | null>(null);
  const [editingPhoto, setEditingPhoto] = useState<PhotoRecord | null>(null);
  const [mapFocus, setMapFocus] = useState<{ lat: number; lng: number; zoom?: number } | null>(null);
  const [selectedAgeYear, setSelectedAgeYear] = useState<number | null>(null);

  // Navigation history stack so Back works across every view (People, Albums, Tags, Map, Folders, Viewer)
  interface NavEntry {
    filter: SidebarFilter;
    searchQuery: string;
    quickChip: QuickChip;
    mapFocus: { lat: number; lng: number; zoom?: number } | null;
    viewerId: string | null;
    viewerContextIds: string[] | null;
    label: string;
  }
  const [navHistory, setNavHistory] = useState<NavEntry[]>([]);

  const labelForFilter = useCallback((f: SidebarFilter): string => {
    switch (f.type) {
      case 'all': return 'All Photos';
      case 'favorites': return 'Starred';
      case 'people': return 'People';
      case 'person': return 'People';
      case 'albums': return 'Albums';
      case 'album': return 'Albums';
      case 'explore': return 'Explore Tags';
      case 'create': return 'Create Studio';
      case 'duplicates': return 'Duplicates';
      case 'map': return 'World Map';
      case 'folder': return baseName(f.path) || 'Folders';
    }
  }, []);

  const pushHistory = useCallback(
    (overrideLabel?: string) => {
      setNavHistory((prev) => [
        ...prev.slice(-29),
        {
          filter,
          searchQuery,
          quickChip,
          mapFocus,
          viewerId,
          viewerContextIds,
          label: overrideLabel || labelForFilter(filter),
        },
      ]);
    },
    [filter, searchQuery, quickChip, mapFocus, viewerId, viewerContextIds, labelForFilter]
  );

  const handleGoBack = useCallback(() => {
    if (editingPhoto) {
      setEditingPhoto(null);
      return;
    }
    if (viewerId) {
      setViewerId(null);
      setViewerContextIds(null);
      return;
    }
    setNavHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setFilter(last.filter);
      setSearchQuery(last.searchQuery);
      setQuickChip(last.quickChip);
      setMapFocus(last.mapFocus);
      setViewerId(last.viewerId);
      setViewerContextIds(last.viewerContextIds);
      return prev.slice(0, -1);
    });
  }, [editingPhoto, viewerId]);

  // Global Alt+Left and Mouse Back button (button === 3)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGoBack();
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        handleGoBack();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [handleGoBack]);

  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [faceScanProgress, setFaceScanProgress] = useState<FaceScanProgress | null>(null);
  const cancelFaceScanRef = useRef(false);
  const [tagScanProgress, setTagScanProgress] = useState<TagScanProgress | null>(null);
  const cancelTagScanRef = useRef(false);

  const [toast, setToast] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  // Load library, faces, and albums once on mount & subscribe to IPC events once
  useEffect(() => {
    if (!window.suvadu) return;

    window.suvadu
      .getLibrary()
      .then((snap) => {
        setWatchedFolders(snap.watchedFolders);
        setPhotos(snap.photos);
      })
      .catch(console.error);

    window.suvadu.getFaces?.().then(setFacesSnap).catch(console.error);
    window.suvadu.getTags?.().then(setTagsSnap).catch(console.error);
    window.suvadu.getAlbums?.().then(setAlbums).catch(console.error);
    window.suvadu.getSystemPaths().then(setSystemPaths).catch(console.error);

    const offProgress = window.suvadu.onScanProgress((prog) => {
      setScanProgress(prog.isScanning ? prog : null);
    });

    const offUpdated = window.suvadu.onLibraryUpdated((snap) => {
      setWatchedFolders(snap.watchedFolders);
      setPhotos(snap.photos);
    });

    const offComplete = window.suvadu.onScanComplete((summary) => {
      if (summary.cancelled) {
        showToast('Scan cancelled');
      } else {
        const secs = (summary.durationMs / 1000).toFixed(1);
        const parts = [`${summary.totalInFolder} photos`];
        if (summary.added > 0) parts.push(`+${summary.added} new`);
        if (summary.removed > 0) parts.push(`−${summary.removed} removed`);
        showToast(`Scanned in ${secs}s (${parts.join(', ')})`);
      }
    });

    return () => {
      offProgress();
      offUpdated();
      offComplete();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [showToast]);

  const favoritesCount = useMemo(
    () => photos.reduce((acc, p) => acc + (p.isFavorite ? 1 : 0), 0),
    [photos]
  );

  const visiblePeopleCount = useMemo(
    () => facesSnap.people.reduce((acc, p) => acc + (p.isHidden ? 0 : 1), 0),
    [facesSnap.people]
  );

  const geotaggedCount = useMemo(
    () => photos.reduce((acc, p) => acc + (hasValidGps(p) ? 1 : 0), 0),
    [photos]
  );

  const uniqueTagsCount = useMemo(() => {
    const s = new Set<string>();
    for (const arr of Object.values(tagsSnap.tagsByPhoto)) {
      for (const t of arr) s.add(t);
    }
    return s.size;
  }, [tagsSnap.tagsByPhoto]);

  const taggedSet = useMemo(
    () => new Set(tagsSnap.scannedPhotoIds),
    [tagsSnap.scannedPhotoIds]
  );

  const scannedSet = useMemo(
    () => new Set(facesSnap.scannedPhotoIds),
    [facesSnap.scannedPhotoIds]
  );

  const manualAlbums = useMemo(
    () => albums.filter((a) => !a.isSmart),
    [albums]
  );

  const activeAlbum = useMemo(
    () => (filter.type === 'album' ? albums.find((a) => a.id === filter.id) ?? null : null),
    [filter, albums]
  );

  const activeAlbumPhotoSet = useMemo(
    () => (activeAlbum && !activeAlbum.isSmart ? new Set(activeAlbum.photoIds) : null),
    [activeAlbum]
  );

  const parsedSearch = useMemo(() => parseSmartQuery(searchQuery), [searchQuery]);

  const activePerson = useMemo(
    () =>
      filter.type === 'person'
        ? facesSnap.people.find((p) => p.id === filter.id) ?? null
        : null,
    [filter, facesSnap.people]
  );

  // Instant in-memory filter + smart search + sort
  const visiblePhotos = useMemo(() => {
    const filtered = photos.filter((p) => {
      if (filter.type === 'favorites' && !p.isFavorite) return false;
      if (filter.type === 'folder' && !isPathInFolder(p.filePath, filter.path)) return false;
      if (filter.type === 'person') {
        const pfaces = facesSnap.facesByPhoto[p.id];
        if (!pfaces || !pfaces.some((f) => f.personId === filter.id)) return false;
        if (selectedAgeYear !== null && activePerson?.dob) {
          const age = calculateAgeAt(activePerson.dob, p.dateTaken);
          if (!age || age.years !== selectedAgeYear) return false;
        }
      }
      if (filter.type === 'album' && activeAlbum) {
        if (activeAlbum.isSmart) {
          if (!matchesSmartAlbumRules(p, activeAlbum.rules, facesSnap.facesByPhoto, tagsSnap.tagsByPhoto)) return false;
        } else if (activeAlbumPhotoSet && !activeAlbumPhotoSet.has(p.id)) {
          return false;
        }
      }
      if (favoritesOnly && !p.isFavorite) return false;
      if (!matchesQuickChip(p, quickChip)) return false;
      if (
        searchQuery.trim() &&
        !matchesParsedSearch(p, parsedSearch, facesSnap.facesByPhoto, tagsSnap.tagsByPhoto)
      ) {
        return false;
      }
      return true;
    });

    const dir = sortOrder === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      switch (sortField) {
        case 'fileName':
          return a.fileName.localeCompare(b.fileName, undefined, { numeric: true }) * dir;
        case 'fileSize':
          return (a.fileSize - b.fileSize) * dir;
        case 'dateModified':
          return (a.dateModified - b.dateModified) * dir;
        case 'dateTaken':
        default:
          return (a.dateTaken - b.dateTaken) * dir;
      }
    });

    return filtered;
  }, [
    photos,
    facesSnap.facesByPhoto,
    tagsSnap.tagsByPhoto,
    filter,
    activeAlbum,
    activeAlbumPhotoSet,
    activePerson?.dob,
    selectedAgeYear,
    favoritesOnly,
    quickChip,
    searchQuery,
    parsedSearch,
    sortField,
    sortOrder,
  ]);

  const selectedPhoto = useMemo(
    () => (selectedId ? photos.find((p) => p.id === selectedId) ?? null : null),
    [photos, selectedId]
  );

  const activePersonAllPhotos = useMemo(() => {
    if (filter.type !== 'person') return [];
    return photos.filter((p) => {
      const pfaces = facesSnap.facesByPhoto[p.id];
      return pfaces && pfaces.some((f) => f.personId === filter.id);
    });
  }, [filter, photos, facesSnap.facesByPhoto]);

  // Reset age chip when leaving or switching person
  useEffect(() => {
    setSelectedAgeYear(null);
  }, [filter.type, filter.type === 'person' ? filter.id : null]);

  const heading = useMemo(() => {
    if (filter.type === 'favorites') return 'Starred Photos';
    if (filter.type === 'folder') return baseName(filter.path) || filter.path;
    if (filter.type === 'person') return activePerson?.name || 'Unnamed Person';
    if (filter.type === 'album') return activeAlbum?.title || 'Album';
    return 'All Photos';
  }, [filter, activePerson, activeAlbum]);

  // --- Phase 2: Offline Face Scanning ---
  const handleStartFaceScan = useCallback(
    async (rescanAll: boolean) => {
      if (!window.suvadu || faceScanProgress?.isScanning) return;

      const targets = rescanAll ? photos : photos.filter((p) => !scannedSet.has(p.id));
      if (targets.length === 0) {
        showToast('All photos are already scanned for faces');
        return;
      }

      cancelFaceScanRef.current = false;
      setFaceScanProgress({
        isScanning: true,
        processed: 0,
        total: targets.length,
        facesFound: 0,
        currentFile: 'Loading offline face models…',
      });

      try {
        await ensureFaceModelsLoaded();
      } catch (err) {
        console.error('Failed to load face recognition models:', err);
        setFaceScanProgress(null);
        showToast('Could not load offline face models');
        return;
      }

      let foundTotal = 0;
      let processed = 0;

      for (const photo of targets) {
        if (cancelFaceScanRef.current) break;

        setFaceScanProgress({
          isScanning: true,
          processed,
          total: targets.length,
          facesFound: foundTotal,
          currentFile: photo.fileName,
        });

        try {
          const detected = await detectFacesInPhoto(photo);
          foundTotal += detected.length;
          const updatedSnap = await window.suvadu.savePhotoFaces(photo.id, detected);
          setFacesSnap(updatedSnap);
        } catch (err) {
          console.warn(`Face scan skipped for ${photo.fileName}:`, err);
        }

        processed++;
        await new Promise((r) => window.setTimeout(r, 8));
      }

      const cancelled = cancelFaceScanRef.current;
      setFaceScanProgress(null);
      showToast(
        cancelled
          ? `Face scan stopped (${processed}/${targets.length} processed)`
          : `Face scan complete — ${foundTotal} faces in ${processed} photos`
      );
    },
    [photos, scannedSet, faceScanProgress?.isScanning, showToast]
  );

  const handleCancelFaceScan = useCallback(() => {
    cancelFaceScanRef.current = true;
  }, []);

  const handleResetFaces = useCallback(async () => {
    if (!window.suvadu) return;
    const snap = await window.suvadu.resetFaces();
    setFacesSnap(snap);
    if (filter.type === 'person') setFilter({ type: 'people' });
    showToast('Cleared face index');
  }, [filter.type, showToast]);

  const handleRenamePerson = useCallback(async (personId: string, name: string) => {
    if (!window.suvadu) return;
    const snap = await window.suvadu.renamePerson(personId, name);
    setFacesSnap(snap);
  }, []);

  const handleMergePeople = useCallback(
    async (targetId: string, sourceId: string) => {
      if (!window.suvadu) return;
      const snap = await window.suvadu.mergePeople(targetId, sourceId);
      setFacesSnap(snap);
      showToast('Merged people');
    },
    [showToast]
  );

  const handleSetPersonHidden = useCallback(async (personId: string, hidden: boolean) => {
    if (!window.suvadu) return;
    const snap = await window.suvadu.setPersonHidden(personId, hidden);
    setFacesSnap(snap);
  }, []);

  const handleSetPersonDob = useCallback(
    async (personId: string, dob: string | null) => {
      if (!window.suvadu?.setPersonDob) return;
      const snap = await window.suvadu.setPersonDob(personId, dob);
      setFacesSnap(snap);
      const person = snap.people.find((p) => p.id === personId);
      showToast(dob ? `Saved date of birth for ${person?.name || 'person'}` : 'Cleared date of birth');
    },
    [showToast]
  );

  const handleAssignFace = useCallback(
    async (faceId: string, personId: string | null, newPersonName?: string) => {
      if (!window.suvadu) return;
      const snap = await window.suvadu.assignFaceToPerson(faceId, personId, newPersonName);
      setFacesSnap(snap);
    },
    []
  );

  const handleSetFeatureFace = useCallback(
    async (personId: string, faceId: string) => {
      if (!window.suvadu?.setPersonCoverFace) return;
      const snap = await window.suvadu.setPersonCoverFace(personId, faceId);
      setFacesSnap(snap);
      const person = snap.people.find((p) => p.id === personId);
      showToast(`Updated feature photo for ${person?.name || 'person'}`);
    },
    [showToast]
  );

  const handleSetFeaturePhoto = useCallback(
    async (personId: string, photoId: string) => {
      const pFaces = (facesSnap.facesByPhoto[photoId] || []).filter(
        (f) => f.personId === personId
      );
      if (pFaces.length === 0) return;
      const best = [...pFaces].sort((a, b) => b.score - a.score)[0];
      await handleSetFeatureFace(personId, best.id);
    },
    [facesSnap.facesByPhoto, handleSetFeatureFace]
  );

  // --- Phase 5: Offline Visual / Object Tagging ---
  const handleStartTagScan = useCallback(
    async (rescanAll: boolean) => {
      if (!window.suvadu?.savePhotoTags || tagScanProgress?.isScanning) return;
      const targets = rescanAll ? photos : photos.filter((p) => !taggedSet.has(p.id));
      if (targets.length === 0) {
        showToast('All photos are already tagged');
        return;
      }

      cancelTagScanRef.current = false;
      setTagScanProgress({
        isScanning: true,
        processed: 0,
        total: targets.length,
        tagsAdded: 0,
        currentFile: 'Loading offline CLIP model…',
      });

      try {
        await ensureVisionModelLoaded();
      } catch (err) {
        console.error('Failed to load visual tagging model:', err);
        setTagScanProgress(null);
        showToast('Could not load offline vision model');
        return;
      }

      let processed = 0;
      let tagsAdded = 0;

      for (const photo of targets) {
        if (cancelTagScanRef.current) break;
        setTagScanProgress({
          isScanning: true,
          processed,
          total: targets.length,
          tagsAdded,
          currentFile: photo.fileName,
        });

        try {
          const tags = await tagPhotoOffline(photo);
          tagsAdded += tags.length;
          const updated = await window.suvadu.savePhotoTags(photo.id, tags);
          setTagsSnap(updated);
        } catch (err) {
          console.warn(`Visual tag skipped for ${photo.fileName}:`, err);
        }

        processed++;
        await new Promise((r) => window.setTimeout(r, 8));
      }

      const cancelled = cancelTagScanRef.current;
      setTagScanProgress(null);
      showToast(
        cancelled
          ? `Tag scan stopped (${processed}/${targets.length})`
          : `Tagged ${processed} photos (${tagsAdded} tags)`
      );
    },
    [photos, taggedSet, tagScanProgress?.isScanning, showToast]
  );

  const handleResetTags = useCallback(async () => {
    if (!window.suvadu?.resetTags) return;
    const snap = await window.suvadu.resetTags();
    setTagsSnap(snap);
    showToast('Cleared visual tags');
  }, [showToast]);

  // --- Phase 4: Albums ---
  const handleCreateAlbum = useCallback(
    async (input: {
      title: string;
      description?: string;
      isSmart?: boolean;
      rules?: SmartAlbumRules;
    }) => {
      if (!window.suvadu?.createAlbum) return;
      const updated = await window.suvadu.createAlbum(input);
      setAlbums(updated);
      showToast(`Created album "${input.title}"`);
    },
    [showToast]
  );

  const handleRenameAlbum = useCallback(async (albumId: string, title: string) => {
    if (!window.suvadu?.renameAlbum) return;
    const updated = await window.suvadu.renameAlbum(albumId, title);
    setAlbums(updated);
  }, []);

  const handleDeleteAlbum = useCallback(
    async (albumId: string) => {
      if (!window.suvadu?.deleteAlbum) return;
      const updated = await window.suvadu.deleteAlbum(albumId);
      setAlbums(updated);
      if (filter.type === 'album' && filter.id === albumId) {
        setFilter({ type: 'albums' });
      }
      showToast('Deleted album');
    },
    [filter, showToast]
  );

  const handleAddPhotoToAlbum = useCallback(
    async (albumId: string, photoId: string) => {
      if (!window.suvadu?.addPhotosToAlbum) return;
      const updated = await window.suvadu.addPhotosToAlbum(albumId, [photoId]);
      setAlbums(updated);
      const album = updated.find((a) => a.id === albumId);
      showToast(`Added to "${album?.title || 'album'}"`);
    },
    [showToast]
  );

  const handleRemovePhotoFromAlbum = useCallback(
    async (albumId: string, photoId: string) => {
      if (!window.suvadu?.removePhotoFromAlbum) return;
      const updated = await window.suvadu.removePhotoFromAlbum(albumId, photoId);
      setAlbums(updated);
      showToast('Removed from album');
    },
    [showToast]
  );

  // --- Phase 1 Actions ---
  const handleAddFolder = useCallback(async (folderPath?: string) => {
    if (!window.suvadu) return;
    const res = await window.suvadu.addAndScanFolder(folderPath);
    if (res.folderPath && res.started) {
      setFilter({ type: 'folder', path: res.folderPath });
    }
  }, []);

  const handleRescanAll = useCallback(async () => {
    if (!window.suvadu) return;
    await window.suvadu.rescanAll();
  }, []);

  const handleRescanFolder = useCallback(async (folderPath: string) => {
    if (!window.suvadu) return;
    await window.suvadu.scanFolder(folderPath);
  }, []);

  const handleRemoveFolder = useCallback(
    async (folderPath: string) => {
      if (!window.suvadu) return;
      const snap = await window.suvadu.removeFolder(folderPath);
      setWatchedFolders(snap.watchedFolders);
      setPhotos(snap.photos);
      if (filter.type === 'folder' && isPathInFolder(filter.path, folderPath)) {
        setFilter({ type: 'all' });
      }
      showToast(`Removed ${baseName(folderPath)} from library`);
    },
    [filter, showToast]
  );

  const handleToggleFavorite = useCallback(async (photoId: string) => {
    if (!window.suvadu) return;
    const next = await window.suvadu.toggleFavorite(photoId);
    setPhotos((prev) =>
      prev.map((p) => (p.id === photoId ? { ...p, isFavorite: next } : p))
    );
  }, []);

  const handleRotatePhoto = useCallback(async (photoId: string, delta: 90 | -90) => {
    if (!window.suvadu) return;
    const nextRot = await window.suvadu.rotatePhoto(photoId, delta);
    setPhotos((prev) =>
      prev.map((p) => (p.id === photoId ? { ...p, rotation: nextRot } : p))
    );
  }, []);

  const handleTrashPhoto = useCallback(
    async (photoId: string) => {
      if (!window.suvadu) return;
      const target = photos.find((p) => p.id === photoId);
      if (!target) return;

      const confirmed = window.confirm(`Move "${target.fileName}" to the Recycle Bin?`);
      if (!confirmed) return;

      const visIdx = visiblePhotos.findIndex((p) => p.id === photoId);
      const nextViewerId =
        viewerId === photoId
          ? visiblePhotos[visIdx + 1]?.id ?? visiblePhotos[visIdx - 1]?.id ?? null
          : viewerId;

      const res = await window.suvadu.trashPhoto(photoId);
      if (res.ok) {
        setPhotos((prev) => prev.filter((p) => p.id !== photoId));
        window.suvadu.getFaces?.().then(setFacesSnap).catch(() => {});
        window.suvadu.getTags?.().then(setTagsSnap).catch(() => {});
        window.suvadu.getAlbums?.().then(setAlbums).catch(() => {});
        if (selectedId === photoId) setSelectedId(nextViewerId);
        if (viewerId === photoId) setViewerId(nextViewerId);
        showToast(`Moved "${target.fileName}" to Recycle Bin`);
      } else {
        showToast(res.error || 'Could not move file to Recycle Bin');
      }
    },
    [photos, visiblePhotos, selectedId, viewerId, showToast]
  );

  const handleTrashMultiple = useCallback(
    async (photoIds: string[]) => {
      if (!window.suvadu || photoIds.length === 0) return;
      const confirmed = window.confirm(
        `Move ${photoIds.length} duplicate photo${photoIds.length === 1 ? '' : 's'} to the Recycle Bin?`
      );
      if (!confirmed) return;

      let trashed = 0;
      const removed = new Set<string>();
      for (const id of photoIds) {
        const res = await window.suvadu.trashPhoto(id);
        if (res.ok) {
          trashed++;
          removed.add(id);
        }
      }
      if (removed.size > 0) {
        setPhotos((prev) => prev.filter((p) => !removed.has(p.id)));
        window.suvadu.getFaces?.().then(setFacesSnap).catch(() => {});
        window.suvadu.getTags?.().then(setTagsSnap).catch(() => {});
        window.suvadu.getAlbums?.().then(setAlbums).catch(() => {});
        showToast(`Moved ${trashed} photo${trashed === 1 ? '' : 's'} to Recycle Bin`);
      }
    },
    [showToast]
  );

  const handleCopyPath = useCallback(
    (filePath: string) => {
      if (!window.suvadu) return;
      void window.suvadu.copyPath(filePath);
      showToast('Copied file path');
    },
    [showToast]
  );

  const handleReveal = useCallback((filePath: string) => {
    if (!window.suvadu) return;
    void window.suvadu.revealInExplorer(filePath);
  }, []);

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      if (!isDragOver) setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) {
      setIsDragOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const items = Array.from(e.dataTransfer.files);
    if (items.length === 0) return;
    const first = items[0] as File & { path?: string };
    if (first.path) {
      await handleAddFolder(first.path);
    }
  };

  const activePhotoFaces = viewerId ? facesSnap.facesByPhoto[viewerId] || [] : [];

  const viewerPhotos = useMemo(() => {
    if (!viewerContextIds) return visiblePhotos;
    const byId = new Map(photos.map((p) => [p.id, p]));
    return viewerContextIds
      .map((id) => byId.get(id))
      .filter((p): p is PhotoRecord => Boolean(p));
  }, [viewerContextIds, visiblePhotos, photos]);

  const backEntry = navHistory.length > 0 ? navHistory[navHistory.length - 1] : null;
  const canGoBack = Boolean(editingPhoto || viewerId || backEntry);

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden relative"
    >
      <TitleBar
        isScanning={Boolean(scanProgress?.isScanning)}
        hasFolders={watchedFolders.length > 0}
        canGoBack={canGoBack}
        backLabel={backEntry?.label}
        onGoBack={handleGoBack}
        onAddFolder={() => void handleAddFolder()}
        onRescanAll={() => void handleRescanAll()}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          watchedFolders={watchedFolders}
          photos={photos}
          favoritesCount={favoritesCount}
          peopleCount={visiblePeopleCount}
          tagsCount={uniqueTagsCount}
          albumsCount={albums.length}
          geotaggedCount={geotaggedCount}
          filter={filter}
          onSelectFilter={(next) => {
            if (next.type !== filter.type || ('path' in next && 'path' in filter && next.path !== filter.path)) {
              pushHistory();
            }
            setFilter(next);
            setSelectedId(null);
            setViewerContextIds(null);
            setMapFocus(null);
          }}
          systemPaths={systemPaths}
          onQuickAddFolder={(p) => void handleAddFolder(p)}
          onRescanFolder={(p) => void handleRescanFolder(p)}
          onRemoveFolder={(p) => void handleRemoveFolder(p)}
          onRevealFolder={handleReveal}
          isScanning={Boolean(scanProgress?.isScanning)}
        />

        {filter.type === 'people' ? (
          <PeopleView
            people={facesSnap.people}
            totalPhotos={photos.length}
            scannedPhotosCount={facesSnap.scannedPhotoIds.length}
            totalFaces={facesSnap.totalFaces}
            scanProgress={faceScanProgress}
            onStartScan={(rescanAll) => void handleStartFaceScan(rescanAll)}
            onCancelScan={handleCancelFaceScan}
            onResetFaces={() => void handleResetFaces()}
            onSelectPerson={(id) => {
              pushHistory('People');
              setFilter({ type: 'person', id });
              setSelectedId(null);
            }}
            onRenamePerson={(id, name) => void handleRenamePerson(id, name)}
            onMergePeople={(t, s) => void handleMergePeople(t, s)}
            onSetHidden={(id, hidden) => void handleSetPersonHidden(id, hidden)}
          />
        ) : filter.type === 'explore' ? (
          <ExploreView
            photos={photos}
            tagsByPhoto={tagsSnap.tagsByPhoto}
            scannedCount={tagsSnap.scannedPhotoIds.length}
            scanProgress={tagScanProgress}
            onStartScan={(rescanAll) => void handleStartTagScan(rescanAll)}
            onCancelScan={() => {
              cancelTagScanRef.current = true;
            }}
            onResetTags={() => void handleResetTags()}
            onSelectTag={(tag) => {
              pushHistory('Explore Tags');
              setFilter({ type: 'all' });
              setQuickChip('all');
              setSearchQuery(tag.includes(' ') ? `tag:"${tag}"` : `tag:${tag}`);
            }}
          />
        ) : filter.type === 'create' ? (
          <CreateStudio
            photos={photos}
            albums={albums}
            people={facesSnap.people}
            facesByPhoto={facesSnap.facesByPhoto}
            tagsByPhoto={tagsSnap.tagsByPhoto}
            onNotify={showToast}
          />
        ) : filter.type === 'albums' ? (
          <AlbumsView
            albums={albums}
            photos={photos}
            facesByPhoto={facesSnap.facesByPhoto}
            people={facesSnap.people}
            onOpenAlbum={(id) => {
              pushHistory('Albums');
              setFilter({ type: 'album', id });
              setSelectedId(null);
            }}
            onCreateAlbum={(input) => void handleCreateAlbum(input)}
            onRenameAlbum={(id, title) => void handleRenameAlbum(id, title)}
            onDeleteAlbum={(id) => void handleDeleteAlbum(id)}
          />
        ) : filter.type === 'duplicates' ? (
          <DuplicatesView
            photos={photos}
            onTrashPhotos={handleTrashMultiple}
            onOpenPhoto={(id, ctxPhotos) => {
              setSelectedId(id);
              setViewerContextIds(ctxPhotos.map((p) => p.id));
              setViewerId(id);
            }}
          />
        ) : filter.type === 'map' ? (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-zinc-950 text-xs text-zinc-400">
                Loading World Map…
              </div>
            }
          >
            <MapView
              photos={photos}
              facesByPhoto={facesSnap.facesByPhoto}
              people={facesSnap.people}
              initialFocus={mapFocus}
              onOpenPhoto={(id, ctxPhotos) => {
                setSelectedId(id);
                setViewerContextIds(ctxPhotos.map((p) => p.id));
                setViewerId(id);
              }}
            />
          </Suspense>
        ) : (
          <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
            <Toolbar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              quickChip={quickChip}
              onQuickChipChange={setQuickChip}
              sortField={sortField}
              sortOrder={sortOrder}
              onSortFieldChange={setSortField}
              onToggleSortOrder={() =>
                setSortOrder((o) => (o === 'desc' ? 'asc' : 'desc'))
              }
              groupMode={groupMode}
              onGroupModeChange={setGroupMode}
              favoritesOnly={favoritesOnly}
              onToggleFavoritesOnly={() => setFavoritesOnly((v) => !v)}
              thumbSize={thumbSize}
              onThumbSizeChange={setThumbSize}
              heading={heading}
              resultCount={visiblePhotos.length}
              onBack={
                filter.type === 'person' || filter.type === 'album' || Boolean(backEntry)
                  ? handleGoBack
                  : undefined
              }
              backLabel={
                filter.type === 'person'
                  ? 'People'
                  : filter.type === 'album'
                  ? 'Albums'
                  : backEntry?.label
              }
            />

            {filter.type === 'all' && !searchQuery.trim() && quickChip === 'all' && !favoritesOnly && (
              <MemoriesBanner
                photos={photos}
                onOpenMemory={(id, groupPhotos) => {
                  setSelectedId(id);
                  setViewerContextIds(groupPhotos.map((p) => p.id));
                  setViewerId(id);
                }}
              />
            )}

            {filter.type === 'person' && activePerson && (
              <SimilarPeopleBanner
                person={activePerson}
                allPeople={facesSnap.people}
                personPhotos={activePersonAllPhotos}
                selectedAgeYear={selectedAgeYear}
                onSelectAgeYear={setSelectedAgeYear}
                onSetDob={handleSetPersonDob}
                onMerge={handleMergePeople}
                onNotify={showToast}
              />
            )}

            <PhotoGrid
              photos={visiblePhotos}
              groupMode={groupMode}
              thumbSize={thumbSize}
              selectedId={selectedId}
              manualAlbums={manualAlbums}
              activeAlbumId={activeAlbum && !activeAlbum.isSmart ? activeAlbum.id : null}
              activePersonId={filter.type === 'person' ? filter.id : null}
              onAddPhotoToAlbum={(albumId, photoId) =>
                void handleAddPhotoToAlbum(albumId, photoId)
              }
              onRemovePhotoFromAlbum={(albumId, photoId) =>
                void handleRemovePhotoFromAlbum(albumId, photoId)
              }
              onSetFeaturePhoto={(personId, photoId) =>
                void handleSetFeaturePhoto(personId, photoId)
              }
              onSelectPhoto={setSelectedId}
              onOpenPhoto={(id) => {
                setSelectedId(id);
                setViewerContextIds(null);
                setViewerId(id);
              }}
              onToggleFavorite={(id) => void handleToggleFavorite(id)}
              onRotatePhoto={(id, delta) => void handleRotatePhoto(id, delta)}
              onTrashPhoto={(id) => void handleTrashPhoto(id)}
              onRevealPhoto={handleReveal}
              onCopyPath={handleCopyPath}
              hasWatchedFolders={watchedFolders.length > 0}
              onAddFolder={() => void handleAddFolder()}
              onQuickAddPictures={
                systemPaths ? () => void handleAddFolder(systemPaths.pictures) : undefined
              }
            />
          </main>
        )}
      </div>

      <StatusBar
        totalCount={photos.length}
        visibleCount={visiblePhotos.length}
        selectedPhoto={selectedPhoto}
        scanProgress={scanProgress}
        faceScanProgress={faceScanProgress}
        tagScanProgress={tagScanProgress}
        toastMessage={toast}
        onCancelScan={() => void window.suvadu?.cancelScan()}
        onCancelFaceScan={handleCancelFaceScan}
        onCancelTagScan={() => {
          cancelTagScanRef.current = true;
        }}
      />

      {viewerId && (
        <PhotoViewer
          photos={viewerPhotos}
          activeId={viewerId}
          faces={activePhotoFaces}
          people={facesSnap.people}
          photoTags={tagsSnap.tagsByPhoto[viewerId] || []}
          onSelectTag={(tag) => {
            pushHistory('Photo');
            setViewerId(null);
            setViewerContextIds(null);
            setFilter({ type: 'all' });
            setQuickChip('all');
            setSearchQuery(tag.includes(' ') ? `tag:"${tag}"` : `tag:${tag}`);
          }}
          onClose={() => {
            setViewerId(null);
            setViewerContextIds(null);
          }}
          onNavigate={(id) => {
            setSelectedId(id);
            setViewerId(id);
          }}
          onToggleFavorite={(id) => void handleToggleFavorite(id)}
          onRotate={(id, delta) => void handleRotatePhoto(id, delta)}
          onTrash={(id) => void handleTrashPhoto(id)}
          onReveal={handleReveal}
          onCopyPath={handleCopyPath}
          onToggleFullscreen={() => void window.suvadu?.toggleFullscreen()}
          onRenamePerson={(id, name) => void handleRenamePerson(id, name)}
          onAssignFace={(faceId, personId, newName) =>
            void handleAssignFace(faceId, personId, newName)
          }
          onSetFeatureFace={(personId, faceId) =>
            void handleSetFeatureFace(personId, faceId)
          }
          onEdit={(photo) => {
            setEditingPhoto(photo);
          }}
          onShowOnMap={(lat, lng) => {
            pushHistory('Photo');
            setViewerId(null);
            setViewerContextIds(null);
            setMapFocus({ lat, lng, zoom: 13 });
            setFilter({ type: 'map' });
          }}
        />
      )}

      {editingPhoto && (
        <PhotoEditor
          photo={editingPhoto}
          onClose={() => setEditingPhoto(null)}
          onSaved={(newPhoto) => {
            setPhotos((prev) => [newPhoto, ...prev]);
            setEditingPhoto(null);
            setSelectedId(newPhoto.id);
            showToast(`Saved "${newPhoto.fileName}"`);
          }}
        />
      )}

      {/* Drag-and-drop overlay */}
      {isDragOver && (
        <div className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-sm border-2 border-dashed border-amber-400 m-3 rounded-2xl flex flex-col items-center justify-center gap-3 pointer-events-none">
          <FolderPlus className="w-10 h-10 text-amber-400" />
          <p className="text-sm font-semibold text-zinc-100">
            Drop a folder to add it to Suvadu
          </p>
        </div>
      )}
    </div>
  );
}
