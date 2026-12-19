import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, LogicalPosition, LogicalSize } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { openUrl } from "@tauri-apps/plugin-opener";
import { open } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  FolderTree,
  Gamepad2,
  Globe,
  HardDriveDownload,
  Layers3,
  Link2,
  MessageCircle,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  Star,
} from "lucide-react";
import clsx from "clsx";
import {
  CATEGORY_ORDER,
  GAME_ORDER,
  GAMES,
  RABBITFX_URLS,
} from "./config/games";
import { SetupWizard } from "./SetupWizard";
import { BrowseTab } from "./BrowseTab";
import type { DownloadEventPayload } from "./BrowseTab";
import { ArcaTab } from "./ArcaTab";
import { DiscordTab } from "./DiscordTab";
import { GameBananaWebTab } from "./GameBananaWebTab";
import { ModelViewerTab } from "./ModelViewerTab";
import { NextcloudTab } from "./NextcloudTab";
import type {
  BootstrapState,
  CategoryKey,
  FixesPanelData,
  GameInventorySummary,
  GameKey,
  GameModPreset,
  GameScanSummary,
  ItemCatalogEntry,
  ItemModsSummary,
  ModDetailSummary,
  ModTogglePreset,
  Settings,
} from "./types";

type ThemeMode = "dark" | "light" | "game";

type DownloadRecord = {
  id: string;
  source: "mod-browser" | "gamebanana" | "arca" | "nextcloud" | "discord" | "manager";
  status: "downloading" | "done" | "error";
  modName: string;
  fileName: string;
  destinationPath: string;
  installedPath?: string;
  previewPath?: string | null;
  message?: string;
  startedAt: number;
  finishedAt?: number;
};

function modPreviewFolderPath(game: GameKey, path: string): string {
  if (game !== "sp") return path;
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const fileName = path.slice(separator + 1).toLowerCase();
  if (!fileName.endsWith(".pak") && !fileName.endsWith(".pak.disabled")) return path;
  return separator >= 0 ? path.slice(0, separator) : path;
}

type AppLanguage = "en" | "de";

type ExperimentalLayout = "main" | "studio" | "sidebar" | "launchpad" | "dock" | "mosaic" | "right-rail";
type ExperimentalCharacterLayout = "auto" | "original-grid" | "portrait-grid" | "compact-grid" | "compact-list";

const EXPERIMENTAL_LAYOUTS: Array<{
  id: ExperimentalLayout;
  name: string;
  description: string;
}> = [
  {
    id: "main",
    name: "Main App",
    description: "Use the stable app's original navigation and Manager arrangement.",
  },
  {
    id: "studio",
    name: "Experimental Studio",
    description: "Game overview, workflow shortcuts, and a compact three-panel Manager.",
  },
  {
    id: "sidebar",
    name: "Command Deck",
    description: "Keep every section in a persistent left-side rail.",
  },
  {
    id: "launchpad",
    name: "Launchpad",
    description: "Turn every app section and utility into a responsive tile grid.",
  },
  {
    id: "dock",
    name: "Floating Dock",
    description: "Move all navigation and utility controls into a bottom dock.",
  },
  {
    id: "mosaic",
    name: "Mosaic Board",
    description: "Arrange the full navigation in a spacious four-column board.",
  },
  {
    id: "right-rail",
    name: "Right Rail",
    description: "Move the full navigation rail to the right side of the workspace.",
  },
];

const EXPERIMENTAL_CHARACTER_LAYOUTS: Array<{
  id: ExperimentalCharacterLayout;
  name: string;
  description: string;
}> = [
  {
    id: "auto",
    name: "Follow launcher",
    description: "Use the original grid with Main App and the compact list with experimental layouts.",
  },
  {
    id: "original-grid",
    name: "Original grid",
    description: "Use the Main App's character grid, card size, and responsive column count.",
  },
  {
    id: "portrait-grid",
    name: "Portrait gallery",
    description: "Show larger character artwork in a roomy gallery grid.",
  },
  {
    id: "compact-grid",
    name: "Compact mosaic",
    description: "Fit more character cards into a dense grid.",
  },
  {
    id: "compact-list",
    name: "Compact list",
    description: "Keep the experimental horizontal character list.",
  },
];

const EXPERIMENTAL_LAYOUT_STORAGE_KEY = "mod-manager-v2.experimental-layout";
const EXPERIMENTAL_CHARACTER_LAYOUT_STORAGE_KEY = "mod-manager-v2.experimental-character-layout";
const MAIN_LAYOUT_STORAGE_KEY = "mod-manager-v2.main-layout";
const MAIN_CHARACTER_LAYOUT_STORAGE_KEY = "mod-manager-v2.main-character-layout";

function isExperimentalLayout(value: string | null): value is ExperimentalLayout {
  return EXPERIMENTAL_LAYOUTS.some((layout) => layout.id === value);
}

function isExperimentalCharacterLayout(value: string | null): value is ExperimentalCharacterLayout {
  return EXPERIMENTAL_CHARACTER_LAYOUTS.some((layout) => layout.id === value);
}

function normalizeLanguage(value: string | null | undefined): AppLanguage {
  return value === "de" ? "de" : "en";
}

function formatEpochLabel(epochSeconds: number | null | undefined, language: AppLanguage): string {
  if (!epochSeconds || !Number.isFinite(epochSeconds) || epochSeconds <= 0) {
    return language === "de" ? "Unbekannt" : "Unknown";
  }

  const date = new Date(epochSeconds * 1000);
  return date.toLocaleString(language === "de" ? "de-DE" : "en-US");
}

function formatDownloadSourceLabel(source: DownloadRecord["source"]): string {
  if (source === "mod-browser") return "Mod Browser";
  if (source === "gamebanana") return "GameBanana";
  if (source === "nextcloud") return "Cloud";
  if (source === "discord") return "Discord";
  if (source === "arca") return "Arca";
  return "Manager";
}

type GameThemeSkin = {
  shell: string;
  shellPanel: string;
  panel: string;
};

type GameCardIdentity = {
  tagline: string;
  overlay: string;
  badge: string;
};

const GAME_THEME_SKINS: Record<GameKey, GameThemeSkin> = {
  gi: {
    shell: "min-h-screen bg-[radial-gradient(circle_at_16%_10%,_rgba(219,234,254,0.22),_transparent_26%),radial-gradient(circle_at_84%_12%,_rgba(252,211,77,0.2),_transparent_28%),radial-gradient(circle_at_26%_84%,_rgba(243,244,246,0.16),_transparent_34%),linear-gradient(180deg,_#1c1f29_0%,_#3b3a37_38%,_#5f5c57_64%,_#2a2d39_100%)] text-slate-100",
    shellPanel: "border border-sky-100/24 bg-stone-800/34 shadow-[0_28px_120px_rgba(18,24,38,0.48)] backdrop-blur-md",
    panel: "border border-amber-100/18 bg-stone-900/42 shadow-[0_22px_80px_rgba(14,18,30,0.36)]",
  },
  hsr: {
    shell: "min-h-screen bg-[radial-gradient(circle_at_14%_10%,_rgba(147,197,253,0.22),_transparent_24%),radial-gradient(circle_at_82%_14%,_rgba(244,208,63,0.18),_transparent_28%),radial-gradient(circle_at_24%_86%,_rgba(167,139,250,0.15),_transparent_30%),linear-gradient(180deg,_#0d1120_0%,_#1a2548_46%,_#221539_72%,_#0d1020_100%)] text-slate-100",
    shellPanel: "border border-blue-200/20 bg-indigo-950/28 shadow-[0_30px_120px_rgba(10,12,34,0.56)] backdrop-blur-md",
    panel: "border border-blue-200/13 bg-indigo-950/38 shadow-[0_22px_80px_rgba(12,10,34,0.38)]",
  },
  wuwa: {
    shell: "min-h-screen bg-[radial-gradient(circle_at_12%_12%,_rgba(226,232,240,0.16),_transparent_24%),radial-gradient(circle_at_84%_16%,_rgba(20,184,166,0.18),_transparent_28%),radial-gradient(circle_at_24%_84%,_rgba(148,163,184,0.14),_transparent_30%),linear-gradient(180deg,_#06090f_0%,_#101923_46%,_#15242c_70%,_#070a10_100%)] text-slate-100",
    shellPanel: "border border-teal-200/18 bg-slate-950/34 shadow-[0_28px_110px_rgba(4,10,16,0.58)] backdrop-blur-md",
    panel: "border border-teal-200/12 bg-slate-950/44 shadow-[0_22px_80px_rgba(4,10,18,0.4)]",
  },
  zzz: {
    shell: "min-h-screen bg-[radial-gradient(circle_at_10%_10%,_rgba(251,191,36,0.2),_transparent_22%),radial-gradient(circle_at_84%_12%,_rgba(249,115,22,0.2),_transparent_26%),radial-gradient(circle_at_24%_82%,_rgba(239,68,68,0.16),_transparent_28%),linear-gradient(180deg,_#16110d_0%,_#2a1b12_38%,_#111827_64%,_#0a0d14_100%)] text-slate-100",
    shellPanel: "border border-amber-200/18 bg-stone-950/34 shadow-[0_28px_110px_rgba(22,12,8,0.56)] backdrop-blur-md",
    panel: "border border-orange-200/14 bg-stone-950/44 shadow-[0_22px_80px_rgba(18,10,10,0.38)]",
  },
  end: {
    shell: "min-h-screen bg-[radial-gradient(circle_at_12%_12%,_rgba(163,230,53,0.24),_transparent_24%),radial-gradient(circle_at_82%_14%,_rgba(52,211,153,0.18),_transparent_28%),radial-gradient(circle_at_22%_84%,_rgba(187,247,208,0.14),_transparent_30%),linear-gradient(180deg,_#05120a_0%,_#0f2b1d_42%,_#1a4430_68%,_#09170f_100%)] text-slate-100",
    shellPanel: "border border-lime-200/20 bg-emerald-950/28 shadow-[0_28px_110px_rgba(6,22,14,0.56)] backdrop-blur-md",
    panel: "border border-lime-200/14 bg-emerald-950/38 shadow-[0_22px_80px_rgba(6,18,12,0.4)]",
  },
  sp: {
    shell: "min-h-screen bg-[radial-gradient(circle_at_14%_10%,_rgba(199,210,254,0.18),_transparent_24%),radial-gradient(circle_at_82%_14%,_rgba(148,163,184,0.16),_transparent_28%),linear-gradient(180deg,_#171a2d_0%,_#20243a_48%,_#0d1020_100%)] text-slate-100",
    shellPanel: "border border-indigo-200/18 bg-slate-950/34 shadow-[0_28px_110px_rgba(12,14,38,0.56)] backdrop-blur-md",
    panel: "border border-indigo-200/12 bg-slate-950/44 shadow-[0_22px_80px_rgba(12,14,38,0.4)]",
  },
};

const GAME_CARD_IDENTITIES: Record<GameKey, GameCardIdentity> = {
  gi: {
    tagline: "Celestial fantasy",
    overlay: "radial-gradient(circle at 84% 14%, rgba(252, 211, 77, 0.2), transparent 28%), radial-gradient(circle at 18% 82%, rgba(191, 219, 254, 0.2), transparent 34%), linear-gradient(145deg, rgba(243, 244, 246, 0.1), transparent 30%)",
    badge: "Ivory Sky",
  },
  hsr: {
    tagline: "Astral railcore",
    overlay: "radial-gradient(circle at 82% 16%, rgba(147, 197, 253, 0.18), transparent 28%), radial-gradient(circle at 18% 82%, rgba(244, 208, 63, 0.14), transparent 34%)",
    badge: "Astral Blue",
  },
  wuwa: {
    tagline: "Stormfront tactical",
    overlay: "linear-gradient(140deg, rgba(226, 232, 240, 0.08), transparent 34%), radial-gradient(circle at 78% 18%, rgba(45, 212, 191, 0.14), transparent 30%)",
    badge: "Steel + Teal",
  },
  zzz: {
    tagline: "Urban impact",
    overlay: "radial-gradient(circle at 84% 12%, rgba(249, 115, 22, 0.18), transparent 28%), linear-gradient(145deg, rgba(251, 191, 36, 0.1), transparent 30%)",
    badge: "Signal Amber",
  },
  end: {
    tagline: "Frontier sci-fi",
    overlay: "radial-gradient(circle at 82% 14%, rgba(163, 230, 53, 0.16), transparent 28%), radial-gradient(circle at 24% 84%, rgba(74, 222, 128, 0.14), transparent 34%)",
    badge: "Frontier Green",
  },
  sp: {
    tagline: "PAK-based mod support",
    overlay: "radial-gradient(circle at 82% 14%, rgba(199, 210, 254, 0.16), transparent 28%), radial-gradient(circle at 24% 84%, rgba(148, 163, 184, 0.14), transparent 34%)",
    badge: "Silver Palace",
  },
};

const TEXFX_URL = "https://gamebanana.com/mods/485763";
const ORFIX_URL = "https://github.com/leotorrez/LeoTools/blob/main/releases/ORFix.ini";
const ORFIX_API_URL = "https://github.com/leotorrez/LeoTools/blob/main/releases/ORFixAPI.ini";

function normalizeTheme(value: string | null | undefined): ThemeMode {
  if (value === "light" || value === "game") {
    return value;
  }
  return "dark";
}

function hexToRgb(value: string): [number, number, number] | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("#")) {
    return null;
  }

  let hex = trimmed.slice(1);
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((ch) => ch + ch)
      .join("");
  }

  if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
    return null;
  }

  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  return [r, g, b];
}

function alphaColor(value: string, alpha: number, fallback: string): string {
  const rgb = hexToRgb(value);
  if (!rgb) {
    return fallback;
  }
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function iconFallbackLabel(category: CategoryKey, itemName: string, itemId: string): string {
  if (category === "ui") {
    return "UI";
  }

  const source = (itemName || itemId || "??").trim();
  const compact = source.replace(/\s+/g, " ");
  return compact.slice(0, 2).toUpperCase();
}

function categoryIconAccent(category: CategoryKey): string {
  if (category === "ui") {
    return "border-cyan-300/45 bg-cyan-400/10";
  }
  if (category === "weapons") {
    return "border-amber-300/45 bg-amber-400/10";
  }
  if (category === "buffervalues") {
    return "border-emerald-300/45 bg-emerald-400/10";
  }
  return "border-violet-300/35 bg-violet-400/10";
}

function leafFolderName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/g, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] ?? trimmed;
}

function normalizeMatchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function scoreItemNameAgainstDrops(itemName: string, droppedFolders: string[]): number {
  const normalizedItem = normalizeMatchText(itemName);
  if (!normalizedItem) {
    return 0;
  }

  const itemTokens = new Set(normalizedItem.split(/\s+/).filter(Boolean));
  let best = 0;

  for (const folder of droppedFolders) {
    const normalizedFolder = normalizeMatchText(folder);
    if (!normalizedFolder) {
      continue;
    }

    if (normalizedFolder === normalizedItem) {
      best = Math.max(best, 100);
      continue;
    }
    if (normalizedFolder.includes(normalizedItem) || normalizedItem.includes(normalizedFolder)) {
      best = Math.max(best, 80);
      continue;
    }

    const folderTokens = normalizedFolder.split(/\s+/).filter(Boolean);
    let overlap = 0;
    for (const token of folderTokens) {
      if (itemTokens.has(token)) {
        overlap++;
      }
    }

    if (overlap > 0) {
      const tokenScore = Math.min(75, Math.floor((overlap / Math.max(1, itemTokens.size)) * 75));
      best = Math.max(best, tokenScore);
    }
  }

  return best;
}

function findBestDropTargetItem(
  inventory: GameInventorySummary | null,
  category: CategoryKey,
  droppedPaths: string[],
): ItemCatalogEntry | null {
  if (!inventory || droppedPaths.length === 0) {
    return null;
  }

  const categoryItems = inventory.categories.find((entry) => entry.category === category)?.items ?? [];
  if (categoryItems.length === 0) {
    return null;
  }

  const folderNames = droppedPaths.map(leafFolderName);
  let bestItem: ItemCatalogEntry | null = null;
  let bestScore = 0;

  for (const item of categoryItems) {
    const scoreFromName = scoreItemNameAgainstDrops(item.name, folderNames);
    const scoreFromId = scoreItemNameAgainstDrops(item.id, folderNames);
    const score = Math.max(scoreFromName, scoreFromId);
    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  // Require a reasonable confidence threshold so we do not pick random items.
  return bestScore >= 45 ? bestItem : null;
}

function findDropTargetItemByPosition(
  inventory: GameInventorySummary | null,
  category: CategoryKey,
  position: { x?: number; y?: number } | null | undefined,
): ItemCatalogEntry | null {
  if (!inventory || !position) {
    return null;
  }

  const px = Number(position.x);
  const py = Number(position.y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) {
    return null;
  }

  const categoryItems = inventory.categories.find((entry) => entry.category === category)?.items ?? [];
  if (categoryItems.length === 0 || typeof document === "undefined") {
    return null;
  }

  const ratio = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const points = [
    { x: px, y: py },
    { x: px / ratio, y: py / ratio },
  ];

  for (const point of points) {
    const node = document.elementFromPoint(point.x, point.y);
    const card = node instanceof HTMLElement
      ? node.closest<HTMLElement>("[data-drop-item-id]")
      : null;
    const itemId = card?.dataset.dropItemId;
    if (!itemId) {
      continue;
    }
    const match = categoryItems.find((item) => item.id === itemId);
    if (match) {
      return match;
    }
  }

  return null;
}

function sanitizeFolderName(value: string): string {
  const cleaned = value
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/^\.+/, "")
    .trim();
  return cleaned || "mod";
}

function parseGameBananaModId(url: string): string | null {
  const match = url.match(/\/mods\/(\d+)/i);
  return match?.[1] ?? null;
}

function toRawGithubUrl(url: string): string {
  const match = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i);
  if (!match) {
    return url;
  }
  const [, owner, repo, path] = match;
  return `https://raw.githubusercontent.com/${owner}/${repo}/${path}`;
}

async function fetchGameBananaJson(endpoint: string): Promise<unknown> {
  const response = await fetch(`https://gamebanana.com/apiv11/${endpoint}`, {
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new Error(`GameBanana API ${response.status}: ${response.statusText}`);
  }

  return response.json() as Promise<unknown>;
}

function extractGameBananaPreviewUrl(record: Record<string, unknown>): string | null {
  const media = record._aPreviewMedia as Record<string, unknown> | null | undefined;
  if (media && typeof media === "object") {
    const rawImages = media._aImages ?? Object.values(media)[0];
    const images = Array.isArray(rawImages) ? (rawImages as Record<string, unknown>[]) : null;
    if (images) {
      for (const image of images) {
        const base = image._sBaseUrl as string | undefined;
        for (const key of ["_sFile530", "_sFile220", "_sFile100", "_sFile"]) {
          if (base && image[key]) {
            return `${base}/${image[key] as string}`;
          }
        }
        if (image._sUrl) {
          return image._sUrl as string;
        }
        if (image.url) {
          return image.url as string;
        }
      }
    }
  }
  return (record._sPreviewUrl as string | null) ?? null;
}

function extractGameBananaFiles(payload: unknown): {
  name: string;
  url: string;
  preview: string | null;
  isMain: boolean;
  isArchive: boolean;
}[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  const record = payload as Record<string, unknown>;
  const filesRaw = record._aFiles as Record<string, unknown>[] | Record<string, Record<string, unknown>> | undefined;
  const rawList = Array.isArray(filesRaw) ? filesRaw : filesRaw ? Object.values(filesRaw) : [];

  const previewUrl = extractGameBananaPreviewUrl(record);

  return (rawList as Record<string, unknown>[])
    .filter((file) => file._sDownloadUrl ?? file._sUrl)
    .map((file) => {
      let url = ((file._sDownloadUrl as string) || (file._sUrl as string) || "").trim();
      if (url.startsWith("/")) {
        url = `https://gamebanana.com${url}`;
      }
      const description = ((file._sDescription as string) || "").toLowerCase();
      const type = ((file._sType as string) || "").toLowerCase();

      const name = ((file._sFile as string) || (file._sName as string) || "download").trim();
      const extensionSource = /\.[^./\\]+$/.test(name) ? name : url.split(/[?#]/, 1)[0];
      const extension = extensionSource
        .split(".")
        .pop()
        ?.toLowerCase();

      return {
        name,
        url,
        preview: previewUrl,
        isMain: /^main(?:\b|[,])/i.test(description.trim()) || type.includes("main"),
        isArchive: ["zip", "7z", "rar", "tar", "gz"].includes(extension ?? ""),
      };
    });
}

function App() {
  type PrimaryTab = "manager" | "browse" | "downloads" | "modding-sites" | "discord" | "nextcloud-side" | "model-viewer" | "fixes" | "settings";
  type ModdingSiteTab = "gbweb" | "arca" | "nextcloud";
  type ExperimentalSettingsSection = "all" | "general" | "layout" | "paths" | "web" | "cloud" | "developer";
  const isExperimentalBuild = import.meta.env.MODE === "experimental";

  const [state, setState] = useState<BootstrapState | null>(null);
  const [draftSettings, setDraftSettings] = useState<Settings | null>(null);
  const [activeGame, setActiveGame] = useState<GameKey | null>(null);
  const [activeCategory, setActiveCategory] = useState<CategoryKey>("characters");
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [inventory, setInventory] = useState<GameInventorySummary | null>(null);
  const [itemMods, setItemMods] = useState<ItemModsSummary | null>(null);
  const [modDetails, setModDetails] = useState<ModDetailSummary | null>(null);
  const [modPreviewImages, setModPreviewImages] = useState<string[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [previewLoadError, setPreviewLoadError] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [iconDataUrls, setIconDataUrls] = useState<Record<string, string>>({});
  const [fixesPanel, setFixesPanel] = useState<FixesPanelData | null>(null);
  const [gameScans, setGameScans] = useState<Partial<Record<GameKey, GameScanSummary>>>({});
  const [error, setError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanLoading, setScanLoading] = useState(false);
  const [itemLoading, setItemLoading] = useState(false);
  const [modDetailsLoading, setModDetailsLoading] = useState(false);
  const [fixesLoading, setFixesLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [togglePath, setTogglePath] = useState<string | null>(null);
  const [renamingModPath, setRenamingModPath] = useState<string | null>(null);
  const [syncingPersistPath, setSyncingPersistPath] = useState<string | null>(null);
  const [previewCopyingPath, setPreviewCopyingPath] = useState<string | null>(null);
  const [persistSyncFeedback, setPersistSyncFeedback] = useState<Record<string, { message: string; kind: "saved" | "unchanged" | "error" }>>({});
  const [renameModInput, setRenameModInput] = useState("");
  const [renameModBusy, setRenameModBusy] = useState(false);
  const [favoriteItemId, setFavoriteItemId] = useState<string | null>(null);
  const [runningFix, setRunningFix] = useState<string | null>(null);
  const [launchingFixSource, setLaunchingFixSource] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PrimaryTab>("manager");
  const [activeModdingSiteTab, setActiveModdingSiteTab] = useState<ModdingSiteTab>("gbweb");
  const [experimentalSettingsSection, setExperimentalSettingsSection] = useState<ExperimentalSettingsSection>("all");
  const [experimentalSettingsSearch, setExperimentalSettingsSearch] = useState("");
  const [experimentalLayout, setExperimentalLayout] = useState<ExperimentalLayout>(() => {
    const savedLayout = window.localStorage.getItem(
      isExperimentalBuild ? EXPERIMENTAL_LAYOUT_STORAGE_KEY : MAIN_LAYOUT_STORAGE_KEY,
    );
    return isExperimentalLayout(savedLayout) ? savedLayout : "studio";
  });
  const [experimentalCharacterLayout, setExperimentalCharacterLayout] = useState<ExperimentalCharacterLayout>(() => {
    const savedLayout = window.localStorage.getItem(
      isExperimentalBuild
        ? EXPERIMENTAL_CHARACTER_LAYOUT_STORAGE_KEY
        : MAIN_CHARACTER_LAYOUT_STORAGE_KEY,
    );
    return isExperimentalCharacterLayout(savedLayout) ? savedLayout : "auto";
  });
  const [importSource, setImportSource] = useState("");
  const [importingMod, setImportingMod] = useState(false);
  const [addCharId, setAddCharId] = useState("");
  const [addCharName, setAddCharName] = useState("");
  const [addingChar, setAddingChar] = useState(false);
  const [addCharFormOpen, setAddCharFormOpen] = useState(false);
  const [removingCharId, setRemovingCharId] = useState<string | null>(null);
  const [itemSearch, setItemSearch] = useState("");
  const [modSearch, setModSearch] = useState("");
  const [iniSection, setIniSection] = useState<string | null>(null);
  const [iniEditPath, setIniEditPath] = useState<string | null>(null);
  const [iniEditKey, setIniEditKey] = useState("");
  const [iniEditBack, setIniEditBack] = useState("");
  const [iniSaving, setIniSaving] = useState(false);
  const [iniSaveMsg, setIniSaveMsg] = useState<string | null>(null);
  const [gamePresets, setGamePresets] = useState<GameModPreset[]>([]);
  const [selectedGamePresetId, setSelectedGamePresetId] = useState("");
  const [gamePresetName, setGamePresetName] = useState("");
  const [gamePresetBusy, setGamePresetBusy] = useState(false);
  const [gamePresetFeedback, setGamePresetFeedback] = useState<string | null>(null);
  const [modTogglePresets, setModTogglePresets] = useState<ModTogglePreset[]>([]);
  const [selectedModTogglePresetId, setSelectedModTogglePresetId] = useState("");
  const [modTogglePresetName, setModTogglePresetName] = useState("");
  const [modTogglePresetBusy, setModTogglePresetBusy] = useState(false);
  const [modTogglePresetFeedback, setModTogglePresetFeedback] = useState<string | null>(null);
  const [batchToggling, setBatchToggling] = useState(false);
  const [themeSaving, setThemeSaving] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<{
    available: boolean;
    current_version: string;
    latest_tag: string;
    app_update_available?: boolean;
    app_current_version?: string;
    app_latest_tag?: string;
    resources_update_available?: boolean;
    resources_current_version?: string;
    resources_latest_tag?: string;
    resources_url: string | null;
    exe_url: string | null;
    updater_url: string | null;
    app_release_notes?: string;
    resources_release_notes?: string;
  } | null>(null);
  const [changelog, setChangelog] = useState<{ title: string; tag: string; notes: string } | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [autoUpdateChecked, setAutoUpdateChecked] = useState(false);
  const [managerCharacterView, setManagerCharacterView] = useState<"grid" | "workspace">("grid");
  const [downloadRecords, setDownloadRecords] = useState<DownloadRecord[]>([]);
  const [lastDownloadFolder, setLastDownloadFolder] = useState<string | null>(null);
  const [installingDownloadedFile, setInstallingDownloadedFile] = useState(false);
  const [downloadInstallError, setDownloadInstallError] = useState<string | null>(null);

  useEffect(() => {
    window.localStorage.setItem(
      isExperimentalBuild ? EXPERIMENTAL_LAYOUT_STORAGE_KEY : MAIN_LAYOUT_STORAGE_KEY,
      experimentalLayout,
    );
  }, [experimentalLayout, isExperimentalBuild]);

  useEffect(() => {
    window.localStorage.setItem(
      isExperimentalBuild
        ? EXPERIMENTAL_CHARACTER_LAYOUT_STORAGE_KEY
        : MAIN_CHARACTER_LAYOUT_STORAGE_KEY,
      experimentalCharacterLayout,
    );
  }, [experimentalCharacterLayout, isExperimentalBuild]);

  const isMainAppLayout = experimentalLayout === "main";
  const isExperimentalLauncherLayout = !isMainAppLayout;
  const effectiveCharacterLayout = experimentalCharacterLayout === "auto"
    ? isMainAppLayout ? "original-grid" : "compact-list"
    : experimentalCharacterLayout;
  const isCharacterGridLayout = effectiveCharacterLayout !== "compact-list";
  const isBrowsingExperimentalCharacterGrid =
    isExperimentalLauncherLayout && activeCategory === "characters" && isCharacterGridLayout &&
    managerCharacterView === "grid" && !itemMods;

  useEffect(() => {
    void invoke<DownloadRecord[]>("load_download_log")
      .then((entries) => {
        if (entries.length) {
          setDownloadRecords(entries.slice().reverse());
        }
      })
      .catch(() => {});
  }, []);

  const [devBackgroundPath, setDevBackgroundPath] = useState<string | null>(null);
  const [devBackgroundDataUrl, setDevBackgroundDataUrl] = useState<string | null>(null);
  const [devIconStatus, setDevIconStatus] = useState<string | null>(null);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [dragDropMsg, setDragDropMsg] = useState<string | null>(null);

  // Keep a ref so the async drag-drop handler always sees the latest itemMods.
  const itemModsRef = useRef(itemMods);
  useEffect(() => { itemModsRef.current = itemMods; }, [itemMods]);
  // Keep refs for matching dropped folders against the latest UI selection/data.
  const inventoryRef = useRef(inventory);
  useEffect(() => { inventoryRef.current = inventory; }, [inventory]);
  const activeCategoryRef = useRef(activeCategory);
  useEffect(() => { activeCategoryRef.current = activeCategory; }, [activeCategory]);

  const persistedSettings = state?.settings ?? null;
  const rememberWebSessions = Boolean(draftSettings?.remember_web_sessions ?? persistedSettings?.remember_web_sessions ?? true);
  const enableLoginHelperHints = Boolean(draftSettings?.enable_login_helper_hints ?? persistedSettings?.enable_login_helper_hints ?? true);
  const enableWebAdblocker = Boolean(draftSettings?.enable_web_adblocker ?? persistedSettings?.enable_web_adblocker ?? true);
  const showNextcloudTabs = Boolean(draftSettings?.show_nextcloud_tabs ?? persistedSettings?.show_nextcloud_tabs ?? true);
  const showModdingSidesTab = Boolean(draftSettings?.show_modding_sides_tab ?? persistedSettings?.show_modding_sides_tab ?? true);
  const gameBananaSavedUsername = (draftSettings?.gamebanana_saved_username ?? persistedSettings?.gamebanana_saved_username ?? "").trim();
  const gameBananaSavedPassword = draftSettings?.gamebanana_saved_password ?? persistedSettings?.gamebanana_saved_password ?? "";
  const arcaSavedUsername = (draftSettings?.arca_saved_username ?? persistedSettings?.arca_saved_username ?? "").trim();
  const arcaSavedPassword = draftSettings?.arca_saved_password ?? persistedSettings?.arca_saved_password ?? "";
  const devModeEnabled = Boolean(draftSettings?.dev_mode ?? persistedSettings?.dev_mode ?? false);
  const showDiscordTab = devModeEnabled && Boolean(draftSettings?.show_discord_tab ?? persistedSettings?.show_discord_tab ?? true);
  const removeDownloadedStockFixesAfterUpdate = Boolean(
    draftSettings?.remove_downloaded_stock_fixes_after_update
      ?? persistedSettings?.remove_downloaded_stock_fixes_after_update
      ?? false,
  );
  const showInstallRepairSetup = Boolean(draftSettings?.dev_show_install_repair ?? false);
  const showPresets = devModeEnabled && Boolean(draftSettings?.dev_show_presets ?? persistedSettings?.dev_show_presets ?? false);
  const showModelViewerTab = devModeEnabled && Boolean(
    draftSettings?.dev_show_model_viewer ?? persistedSettings?.dev_show_model_viewer ?? false,
  );
  const gameSelectorPosition = draftSettings?.game_selector_position ?? persistedSettings?.game_selector_position ?? "right";
  const canMigrateLegacyInstall = Boolean(state?.can_migrate_install);
  const devUseImageBackground = Boolean(
    draftSettings?.dev_use_image_background ?? persistedSettings?.dev_use_image_background ?? false,
  );
  const devUseAllBackgrounds = Boolean(
    draftSettings?.dev_use_all_backgrounds ?? persistedSettings?.dev_use_all_backgrounds ?? false,
  );
  const language = normalizeLanguage(draftSettings?.language ?? persistedSettings?.language);
  const modSortOrder = draftSettings?.mod_sort_order ?? persistedSettings?.mod_sort_order ?? "name";
  const L = language === "de"
    ? {
        modBrowser: "Mod-Browser",
        downloads: "Downloads",
        moddingSides: "Modding-Seiten",
        discord: "Discord",
        cloudSide: "Cloud Side",
        modelViewer: "Modell-Viewer",
        fixManager: "Fix-Manager",
        settings: "Einstellungen",
        refreshState: "Status aktualisieren",
        saveSettings: "Einstellungen speichern",
        createMissingFolders: "Fehlende Ordner erstellen",
        cleanCharacterMods: "Charakter-Mod-Ordner bereinigen",
        cleaningCharacterFolders: "Charakter-Ordner werden bereinigt...",
        noConfiguredModFolder: "Für dieses Spiel ist kein Mod-Ordner konfiguriert.",
        installRepairSetup: "Setup installieren/reparieren",
        migrateInstall: "Installation verschieben",
        migrateInstallDescription: "Verschiebt Mod Manager aus einem benutzerdefinierten Installationsordner nach LocalAppData und aktualisiert die Verknüpfungen.",
        migrateInstallConfirm: "Mod Manager nach LocalAppData\\Programs verschieben? Einstellungen, Ressourcen und benutzerdefinierte Fixes werden übernommen. Die Verknüpfungen werden aktualisiert und die App anschließend neu gestartet.",
        removeStockFixes: "Stock-Fixes nach Ressourcen-Update entfernen (benutzerdefinierte Fixes behalten)",
        fixLaunchDescription: "Launch startet den Fix in einem eigenen Fenster aus dem Ressourcenordner. Run startet ihn in einem eigenen Fenster mit dem ausgewählten Ordner als Arbeitsverzeichnis. Tools mit eigener Ordnerauswahl können Runs Arbeitsverzeichnis ignorieren.",
        runInConsole: "In einem separaten Konsolenfenster gestartet.",
        runAsGui: "Als GUI im ausgewählten Ordner gestartet.",
        launchExternally: "Als separates Fenster gestartet.",
        installDownloadedFile: "Heruntergeladene Datei installieren",
        createShortcut: "Verknüpfung erstellen",
        timeAdded: "Hinzugefügt",
        sort: "Sortierung",
        sortName: "Name",
        sortTimeAdded: "Hinzugefügt (neueste zuerst)",
        settingsEditor: "Einstellungseditor",
        appVersion: "App-Version",
        resourcesVersion: "Ressourcen-Version",
        theme: "Theme",
        lastSelectedGame: "Zuletzt gewähltes Spiel",
        gameSelectorPosition: "Position der Spielauswahl",
        gameSelectorLeft: "Links neben Manager",
        gameSelectorRight: "Ganz rechts im Header",
        language: "Sprache",
        updateInteraction: "Updates und Interaktion",
        devMode: "Dev-Modus (zeigt unten Entwickleroptionen)",
        devModeWarning: "Warnung: Der Entwicklermodus nutzt experimentelle Funktionen und sollte für die normale Nutzung deaktiviert bleiben.",
        autoCheckUpdates: "Updates beim Start automatisch pruefen (mit Bestaetigung)",
        rightClickToggle: "Rechtsklick schaltet Mods um",
        rememberSessions: "Web-Sitzungen/Login-Cookies merken (schnelleres Einloggen)",
        loginHints: "Login-Hinweise in Web-Tabs aktivieren",
        adblock: "Integrierte Basis-Werbe- und Tracker-Blockierung für Web-Tabs aktivieren",
        showModdingTabs: "Modding-Seiten-Tab anzeigen",
        showDiscord: "Discord-Tab anzeigen",
        showCloudTabs: "Cloud-Tabs anzeigen (Public Share + Cloud-Seite)",
        quickLoginSave: "Schnellspeicher für Logins (Arca + GameBanana)",
        quickLoginDesc: "Speichert Zugangsdaten lokal in den Einstellungen für schnelles Autofill in den integrierten Browser-Tabs.",
        devModeSection: "Entwicklermodus",
        useImageBg: "Bildhintergrund verwenden (Bild vs. normal umschalten)",
        useAllBg: "app/all-Hintergründe für alle Spiele nutzen (aus = pro Spiel ein Ordner)",
        showInstallRepair: "Setup installieren/reparieren anzeigen",
        showPresets: "Mod-Presets aktivieren",
        showModelViewer: "Modell-Viewer-Tab anzeigen",
      }
    : {
        modBrowser: "Mod-Browser",
        downloads: "Downloads",
        moddingSides: "Modding Sides",
        discord: "Discord",
        cloudSide: "Cloud Side",
        modelViewer: "Model Viewer",
        fixManager: "Fix Manager",
        settings: "Settings",
        refreshState: "Refresh state",
        saveSettings: "Save Settings",
        createMissingFolders: "Create Missing Folders",
        cleanCharacterMods: "Clean character mod folders",
        cleaningCharacterFolders: "Cleaning character folders...",
        noConfiguredModFolder: "No mod folder is configured for this game.",
        installRepairSetup: "Install/Repair Setup",
        migrateInstall: "Move Installation",
        migrateInstallDescription: "Moves Mod Manager from a custom installation folder to LocalAppData and updates its shortcuts.",
        migrateInstallConfirm: "Move Mod Manager to LocalAppData\\Programs? Settings, resources, and custom fixes will be copied. Shortcuts will be updated and the app will restart.",
        removeStockFixes: "Remove stock fixes after resources update (keep custom fixes)",
        fixLaunchDescription: "Launch starts the fix in its own window from the resources folder. Run starts it in its own window with the selected folder as its working directory. Tools with their own folder picker may ignore Run's working directory.",
        runInConsole: "Started in a separate console window.",
        runAsGui: "Started as a GUI in the selected folder.",
        launchExternally: "Started as a standalone window.",
        installDownloadedFile: "Install Downloaded File",
        createShortcut: "Create Shortcut",
        timeAdded: "Time added",
        sort: "Sort",
        sortName: "Name",
        sortTimeAdded: "Time Added (newest first)",
        settingsEditor: "Settings Editor",
        appVersion: "App Version",
        resourcesVersion: "Resources Version",
        theme: "Theme",
        lastSelectedGame: "Last Selected Game",
        gameSelectorPosition: "Game Selector Position",
        gameSelectorLeft: "Left of Manager",
        gameSelectorRight: "Far right in header",
        language: "Language",
        updateInteraction: "Update & Interaction",
        devMode: "Dev Mode (shows dev customization options below)",
        devModeWarning: "Warning: Developer Mode uses experimental features and should stay disabled for normal use.",
        autoCheckUpdates: "Auto-check updates on startup (with confirmation)",
        rightClickToggle: "Right-click toggles mods",
        rememberSessions: "Remember web sessions/login cookies (faster sign-in)",
        loginHints: "Enable login helper hints in web tabs",
        adblock: "Enable built-in basic ad/tracker blocking for web tabs",
        showModdingTabs: "Show Modding Sides tab",
        showDiscord: "Show Discord tab",
        showCloudTabs: "Show Cloud tabs (public share + side)",
        quickLoginSave: "Quick Login Save (Arca + GameBanana)",
        quickLoginDesc: "Stores credentials locally in settings for quick autofill in the in-app browser tabs.",
        devModeSection: "Developer Mode",
        useImageBg: "Use image background (toggle image vs normal)",
        useAllBg: "Use app/all backgrounds for all games (off = per-game folders)",
        showInstallRepair: "Show Install/Repair Setup",
        showPresets: "Enable mod presets",
        showModelViewer: "Show Model Viewer tab",
      };
  const highlightedGame = activeGame ?? persistedSettings?.last_selected_game ?? "gi";
  const highlightedGameConfig = GAMES[highlightedGame];
  const activeGameTheme = GAME_THEME_SKINS[highlightedGame];
  const currentModRoot = persistedSettings?.mod_paths[highlightedGame] ?? "";
  const activeScriptTarget = draftSettings?.script_targets[highlightedGame] ?? currentModRoot;
  // Ref so the async drag-drop handler always sees the latest highlighted game.
  const highlightedGameRef = useRef(highlightedGame);
  useEffect(() => { highlightedGameRef.current = highlightedGame; }, [highlightedGame]);
  const persistedSettingsRef = useRef(persistedSettings);
  useEffect(() => { persistedSettingsRef.current = persistedSettings; }, [persistedSettings]);
  const legacyInstallBaseDirRef = useRef(state?.legacy_install?.base_dir ?? null);
  useEffect(() => { legacyInstallBaseDirRef.current = state?.legacy_install?.base_dir ?? null; }, [state?.legacy_install?.base_dir]);
  const configuredGames = persistedSettings
    ? GAME_ORDER.filter((gameId) => Boolean(persistedSettings.mod_paths[gameId]))
    : [];
  const configuredCount = configuredGames.length;
  const currentCategory = inventory?.categories.find((category) => category.category === activeCategory) ?? null;
  const filteredItems = (currentCategory?.items ?? []).filter((item) => {
    if (!itemSearch.trim()) return true;
    const q = itemSearch.trim().toLowerCase();
    return item.name.toLowerCase().includes(q) || item.id.toLowerCase().includes(q);
  });
  const sortedItemMods = itemMods
    ? [...itemMods.mods].sort((left, right) => {
        if (left.disabled !== right.disabled) {
          return Number(left.disabled) - Number(right.disabled);
        }
        if (modSortOrder === "time_added") {
          const timeDelta = (right.time_added_epoch ?? 0) - (left.time_added_epoch ?? 0);
          if (timeDelta !== 0) {
            return timeDelta;
          }
        }
        return left.display_name.localeCompare(right.display_name, undefined, { sensitivity: "base" });
      })
    : [];
  const filteredSortedItemMods = sortedItemMods.filter((mod) => {
    if (!modSearch.trim()) {
      return true;
    }

    const query = modSearch.trim().toLowerCase();
    return mod.display_name.toLowerCase().includes(query) || mod.name.toLowerCase().includes(query);
  });
  const settingsSearchQuery = experimentalSettingsSearch.trim().toLowerCase();
  const experimentalSettingsTerms: Record<Exclude<ExperimentalSettingsSection, "all">, string> = {
    general: "general basics appearance theme language game selector version update updates interaction auto-check right-click sessions login hints adblock stock fixes modding tabs cloud tabs",
    layout: "layout layouts appearance main studio command deck sidebar launchpad floating dock mosaic right rail navigation manager character characters grid gridview gallery portrait compact list cards view display",
    paths: "paths folders directory mod game install browse",
    web: "web login session cookies browser adblock gamebanana arca download",
    cloud: "cloud nextcloud share link",
    developer: "developer dev mode presets background icon model viewer discord",
  };
  const showExperimentalSettingsSection = (section: Exclude<ExperimentalSettingsSection, "all">) => {
    if (experimentalSettingsSection !== "all" && experimentalSettingsSection !== section) return false;
    return !settingsSearchQuery || experimentalSettingsTerms[section].includes(settingsSearchQuery);
  };
  const experimentalSettingsNavigation: Array<{ id: ExperimentalSettingsSection; label: string }> = [
    { id: "all", label: "All settings" }, { id: "general", label: "General" },
    { id: "layout", label: "Layout" }, { id: "paths", label: "Mod paths" },
    { id: "web", label: "Web & sign-in" }, { id: "cloud", label: "Cloud links" },
    { id: "developer", label: "Developer settings" },
  ];
  const visibleExperimentalSettingsNavigation = experimentalSettingsNavigation.filter((section) => {
    if (!settingsSearchQuery || section.id === "all") return true;
    const terms = experimentalSettingsTerms[section.id];
    return (section.label + " " + terms).toLowerCase().includes(settingsSearchQuery);
  });
  const managerStatusMessage = loading ? "Loading app state" : scanLoading ? "Scanning " + highlightedGameConfig.name + " mod folders" : itemLoading ? "Loading selected item mods" : modDetailsLoading ? "Loading selected mod details" : savingSettings ? "Saving settings" : updateDownloading ? "Applying update" : updateChecking ? "Checking for updates" : saveMessage || updateMsg || "Ready";
  const currentPreviewPath = modPreviewImages[previewIndex] ?? modPreviewImages[0] ?? null;
  const themeMode = normalizeTheme(draftSettings?.theme ?? persistedSettings?.theme);
  const isGameTheme = themeMode === "game";
  const gameAccent = highlightedGameConfig.accent;

  const shellClassName =
    themeMode === "light"
      ? "min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(59,130,246,0.11),_transparent_36%),radial-gradient(circle_at_88%_8%,_rgba(20,184,166,0.09),_transparent_30%),linear-gradient(180deg,_#e7edf6_0%,_#d7e0ec_48%,_#c3cfde_100%)] text-slate-900"
      : themeMode === "game"
        ? activeGameTheme.shell
        : "min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(14,165,233,0.12),_transparent_28%),radial-gradient(circle_at_84%_12%,_rgba(34,197,94,0.10),_transparent_24%),linear-gradient(180deg,_#020617_0%,_#0b1220_52%,_#030712_100%)] text-slate-100";

  const shellPanelClassName =
    themeMode === "light"
      ? "border border-slate-300/45 bg-slate-50/66 shadow-[0_18px_50px_rgba(15,23,42,0.10)] backdrop-blur-md"
      : themeMode === "game"
        ? activeGameTheme.shellPanel
        : "border border-slate-700/45 bg-slate-950/55 shadow-[0_24px_90px_rgba(0,0,0,0.52)] backdrop-blur-md";

  const panelClassName =
    themeMode === "light"
      ? "border border-slate-300/45 bg-slate-50/62 shadow-[0_14px_40px_rgba(15,23,42,0.08)]"
      : themeMode === "game"
        ? activeGameTheme.panel
        : "border border-slate-700/40 bg-slate-950/62 shadow-[0_22px_80px_rgba(2,6,20,0.40)]";

  const textMutedClassName = themeMode === "light" ? "text-slate-700" : "text-slate-400";
  const gameAccentStrong = alphaColor(gameAccent, 0.44, "rgba(56, 189, 248, 0.44)");
  const gameAccentMedium = alphaColor(gameAccent, 0.28, "rgba(56, 189, 248, 0.28)");
  const gameAccentSoft = alphaColor(gameAccent, 0.16, "rgba(56, 189, 248, 0.16)");
  const gameAccentFaint = alphaColor(gameAccent, 0.1, "rgba(56, 189, 248, 0.1)");
  const devBackgroundStyle: CSSProperties | undefined = (devBackgroundDataUrl || devBackgroundPath)
    ? {
        backgroundImage: `linear-gradient(rgba(2, 6, 23, 0.56), rgba(2, 6, 23, 0.48)), url(${devBackgroundDataUrl ?? toAssetSrc(devBackgroundPath ?? "")})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat",
        backgroundAttachment: "fixed",
      }
    : undefined;

  const gameAccentPillStyle: CSSProperties | undefined = isGameTheme
    ? {
        borderColor: gameAccentMedium,
        backgroundColor: gameAccentSoft,
        color: "#eaf6ff",
      }
    : undefined;

  const navActiveClassName =
    themeMode === "light"
      ? "border-slate-400/65 bg-slate-900/8 text-slate-900"
      : themeMode === "game"
        ? "text-white"
        : "border-white/25 bg-white/15 text-white";
  const navActiveStyle: CSSProperties | undefined = isGameTheme
    ? {
        borderColor: gameAccentStrong,
        backgroundColor: gameAccentSoft,
      }
    : undefined;
  const navIdleClassName =
    themeMode === "light"
      ? "border-slate-300/65 text-slate-700 hover:bg-slate-900/6"
      : themeMode === "game"
        ? "text-slate-200/90 hover:bg-white/10"
        : "border-white/10 text-slate-300 hover:bg-white/8";
  const navIdleStyle: CSSProperties | undefined = isGameTheme
    ? {
        borderColor: gameAccentFaint,
      }
    : undefined;
  const managerControlCardClassName =
    themeMode === "light"
      ? "rounded-2xl border border-slate-300/70 bg-white/88 p-4 shadow-[0_8px_24px_rgba(15,23,42,0.08)]"
      : themeMode === "game"
        ? "rounded-2xl border border-white/14 bg-white/8 p-4"
      : "rounded-2xl border border-white/8 bg-white/4 p-4";
  const managerControlInputClassName =
    themeMode === "light"
      ? "w-full rounded-xl border border-slate-300/75 bg-white px-3 py-2.5 text-sm leading-5 text-slate-900 placeholder:text-slate-500"
      : themeMode === "game"
        ? "w-full rounded-xl border border-white/18 bg-white/8 px-3 py-2.5 text-sm leading-5 text-slate-100 placeholder:text-slate-300/85"
      : "w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2.5 text-sm leading-5 text-white placeholder:text-slate-500";
  const managerControlInputMonoClassName =
    themeMode === "light"
      ? "w-full rounded-xl border border-slate-300/75 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-500"
      : "w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 font-mono text-sm text-white";

  useEffect(() => {
    if (activeTab === "discord" && !showDiscordTab) {
      setActiveTab("manager");
      return;
    }

    if (activeTab === "model-viewer" && !showModelViewerTab) {
      setActiveTab("manager");
      return;
    }

    if (activeTab === "modding-sites" && !showModdingSidesTab) {
      setActiveTab("manager");
      return;
    }

    if (activeTab === "nextcloud-side" && !showNextcloudTabs) {
      setActiveTab("manager");
      return;
    }
  }, [activeTab, showDiscordTab, showModelViewerTab, showModdingSidesTab, showNextcloudTabs]);

  useEffect(() => {
    if (!showNextcloudTabs && activeModdingSiteTab === "nextcloud") {
      setActiveModdingSiteTab("gbweb");
    }
  }, [activeModdingSiteTab, showNextcloudTabs]);

  useEffect(() => {
    let cancelled = false;

    if (!devModeEnabled || !devUseImageBackground) {
      setDevBackgroundPath(null);
      setDevBackgroundDataUrl(null);
      return;
    }

    void invoke<string | null>("resolve_dev_background_path", {
      game: highlightedGame,
      useAllFolder: devUseAllBackgrounds,
    })
      .then((path) => {
        if (!cancelled) {
          setDevBackgroundPath(path ?? null);
          if (!path) {
            setDevBackgroundDataUrl(null);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDevBackgroundPath(null);
          setDevBackgroundDataUrl(null);
        }
      });

    void invoke<string | null>("resolve_dev_background_data_url", {
      game: highlightedGame,
      useAllFolder: devUseAllBackgrounds,
    })
      .then((dataUrl) => {
        if (!cancelled) {
          setDevBackgroundDataUrl(dataUrl ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDevBackgroundDataUrl(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [devModeEnabled, devUseImageBackground, devUseAllBackgrounds, highlightedGame]);

  useEffect(() => {
    void invoke<string | null>("apply_dev_window_icon")
      .then((path) => {
        setDevIconStatus(path ? `Applied icon: ${path}` : "No mm icon file found in app/icons or app/icon.");
      })
      .catch((err) => {
        setDevIconStatus(`Icon apply failed: ${err instanceof Error ? err.message : String(err)}`);
      });
  }, []);

  async function pickFolder(initial?: string) {
    const picked = await open({
      directory: true,
      multiple: false,
      defaultPath: initial?.trim() ? initial : undefined,
      title: "Select folder",
    });

    if (!picked) {
      return null;
    }

    return Array.isArray(picked) ? picked[0] ?? null : picked;
  }

  function updateDraftSettings(updater: (current: Settings) => Settings) {
    setDraftSettings((current) => (current ? updater(current) : current));
    setSaveMessage(null);
  }

  async function persistSettingsPatch(patch: Partial<Settings>) {
    const currentSettings = persistedSettingsRef.current;
    if (!currentSettings) {
      return;
    }

    const nextSettings = { ...currentSettings, ...patch };
    await invoke<string>("save_legacy_settings", {
      baseDir: legacyInstallBaseDirRef.current,
      settings: nextSettings,
    });

    setState((current) => (current ? { ...current, settings: nextSettings } : current));
    setDraftSettings((current) => (current ? { ...current, ...patch } : nextSettings));
  }

  function toAssetSrc(path: string): string {
    const localPath = path.replace(/^file:\/+/i, "").replace(/^\/+([A-Za-z]:)/, "$1").replace(/\//g, "\\");
    try {
      const assetUrl = convertFileSrc(localPath);
      return assetUrl.replace(/#/g, "%23").replace(/\?/g, "%3F");
    } catch {
      return path;
    }
  }

  async function loadItemMods(
    gameId: GameKey,
    category: CategoryKey,
    item: ItemCatalogEntry,
    modRoot: string,
    options?: { showLoading?: boolean },
  ) {
    const showLoading = options?.showLoading ?? true;
    if (showLoading) {
      setItemLoading(true);
    }

    try {
      const nextMods = await invoke<ItemModsSummary>("load_item_mods", {
        game: gameId,
        category,
        itemId: item.id,
        itemName: item.name,
        modRoot,
      });
      setItemMods(nextMods);
      setActiveItemId(item.id);
      setModSearch("");
    } finally {
      if (showLoading) {
        setItemLoading(false);
      }
    }
  }

  async function loadGameState(
    gameId: GameKey,
    preferredItemId?: string | null,
    options?: { showItemLoading?: boolean },
  ) {
    if (!persistedSettings) {
      return;
    }

    const modRoot = persistedSettings.mod_paths[gameId] ?? "";
    setScanLoading(true);
    setScanError(null);

    try {
      const [nextScan, nextInventory] = await Promise.all([
        invoke<GameScanSummary>("scan_game_mods", { game: gameId, modRoot }),
        invoke<GameInventorySummary>("load_game_inventory", { game: gameId, modRoot }),
      ]);
      setGameScans((current) => ({ ...current, [gameId]: nextScan }));
      setInventory(nextInventory);

      const categoryData = nextInventory.categories.find((category) => category.category === activeCategory);
      const firstItem = categoryData?.items[0] ?? null;
      const nextItem = categoryData?.items.find((item) => item.id === preferredItemId)
        ?? (activeCategory === "characters" ? null : firstItem);

      if (nextItem) {
        await loadItemMods(gameId, activeCategory, nextItem, modRoot, {
          showLoading: options?.showItemLoading ?? true,
        });
        if (activeCategory === "characters") {
          setManagerCharacterView("workspace");
        }
      } else {
        setItemMods(null);
        setModDetails(null);
        setActiveItemId(null);
        if (activeCategory === "characters") {
          setManagerCharacterView("grid");
        }
      }
    } catch (loadError) {
      setScanError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setScanLoading(false);
    }
  }

  async function refresh() {
    setLoading(true);
    setError(null);

    try {
      const nextState = await invoke<BootstrapState>("load_bootstrap_state");
      const pendingChangelog = await invoke<{ tag: string; notes: string } | null>("consume_pending_app_changelog");
      if (pendingChangelog) {
        setChangelog({
          title: "App update",
          tag: pendingChangelog.tag,
          notes: pendingChangelog.notes,
        });
      }
      const nextGame = GAME_ORDER.includes(nextState.settings.last_selected_game)
        ? nextState.settings.last_selected_game
        : "gi";
      const resolvedState =
        nextGame === nextState.settings.last_selected_game
          ? nextState
          : {
              ...nextState,
              settings: {
                ...nextState.settings,
                last_selected_game: nextGame,
              },
            };
      setState(resolvedState);
      setDraftSettings(resolvedState.settings);
      setActiveGame(nextGame);
      const overviewEntries = await Promise.all(
        GAME_ORDER.map(async (gameId) => {
          const modRoot = (nextState.settings.mod_paths[gameId] ?? "").trim();
          if (!modRoot) {
            return [gameId, null] as const;
          }

          try {
            const nextScan = await invoke<GameScanSummary>("scan_game_mods", { game: gameId, modRoot });
            return [gameId, nextScan] as const;
          } catch {
            return [gameId, null] as const;
          }
        }),
      );
      setGameScans(
        overviewEntries.reduce<Partial<Record<GameKey, GameScanSummary>>>((acc, [gameId, nextScan]) => {
          if (nextScan) {
            acc[gameId] = nextScan;
          }
          return acc;
        }, {}),
      );
      if (nextState.settings.mod_paths) {
        const created = await invoke<string[]>("ensure_buffer_values_folders", {
          modPaths: nextState.settings.mod_paths ?? {},
        }).catch(() => []);
        if (created.length > 0) {
          const names = created
            .map((key) => (key in GAMES ? GAMES[key as GameKey].name : key.toUpperCase()))
            .join(", ");
          setSaveMessage(`Created missing BufferValues folders for: ${names}.`);
        }
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setLoading(false);
    }
  }

  async function loadFixes(gameId: GameKey) {
    setFixesLoading(true);

    try {
      const nextPanel = await invoke<FixesPanelData>("load_fixes_panel", { game: gameId });
      setFixesPanel(nextPanel);
    } finally {
      setFixesLoading(false);
    }
  }

  async function handleOpenRabbitFx(gameId: GameKey) {
    const url = RABBITFX_URLS[gameId];
    if (!url) {
      return;
    }

    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank");
    }
  }

  async function handleInstallLatestRabbitFx(gameId: GameKey) {
    const url = RABBITFX_URLS[gameId];
    if (!url) {
      setScanError(`No RabbitFX page is configured for ${GAMES[gameId].name}.`);
      return;
    }

    const modId = parseGameBananaModId(url);
    if (!modId) {
      setScanError("Could not determine the RabbitFX mod id from its URL.");
      return;
    }

    const modRoot = persistedSettings?.mod_paths[gameId]?.trim() ?? "";
    if (!modRoot) {
      setScanError(`No mod root configured for ${GAMES[gameId].name}.`);
      return;
    }

    setFixesLoading(true);
    setScanError(null);
    let requestId = `rabbitfx-${gameId}-${Date.now()}`;
    let requestModName = `RabbitFX ${GAMES[gameId].shortLabel}`;
    let requestFileName = "main file";
    const destinationPath = `${modRoot.replace(/[\\/]+$/, "")}/BufferValues`;

    try {
      const payload = await fetchGameBananaJson(`Mod/${modId}/ProfilePage`);
      const files = extractGameBananaFiles(payload);
      const file = files.find((entry) => entry.isMain && entry.isArchive)
        ?? files.find((entry) => entry.isArchive);

      if (!file?.url) {
        throw new Error("No downloadable file was found on the RabbitFX page.");
      }

      const record = payload as Record<string, unknown>;
      const modName = sanitizeFolderName((record._sName as string) || GAMES[gameId].name);
      const bufferValuesRoot = `${modRoot.replace(/[\\/]+$/, "")}/BufferValues`;
      requestId = `rabbitfx-${gameId}-${Date.now()}`;
      requestModName = modName;
      requestFileName = file.name;

      handleDownloadEvent({
        kind: "start",
        id: requestId,
        modName,
        fileName: file.name,
        destinationPath: bufferValuesRoot,
      });

      // Disable existing RabbitFX folders before installing the latest one.
      await invoke<ItemModsSummary>("load_item_mods", {
        game: gameId,
        category: "buffervalues",
        itemId: "__root__",
        itemName: "__root__",
        modRoot,
      })
        .then(async (modsSummary) => {
          const modNameLower = modName.toLowerCase();
          const directMatches = modsSummary.mods.filter(
            (entry) => !entry.disabled && entry.display_name.toLowerCase().startsWith(modNameLower),
          );
          const fallbackMatches = modsSummary.mods.filter(
            (entry) => !entry.disabled && /rabbitfx|rabbit/i.test(entry.display_name),
          );
          const toDisable = directMatches.length > 0 ? directMatches : fallbackMatches;

          for (const entry of toDisable) {
            await invoke<string>("toggle_mod_folder", {
              game: highlightedGame,
              path: entry.path,
            }).catch(() => {});
          }
        })
        .catch(() => {});

      const installResult = await invoke<{
        installed_path: string;
        destination_path: string;
        preview_path: string | null;
      }>("download_and_install_mod", {
        url: file.url,
        destItemPath: bufferValuesRoot,
        modName,
        previewUrl: file.preview,
      });

      handleDownloadEvent({
        kind: "success",
        id: requestId,
        modName,
        fileName: file.name,
        destinationPath: installResult.destination_path,
        installedPath: installResult.installed_path,
        previewPath: installResult.preview_path,
      });

      await loadGameState(gameId, activeItemId, { showItemLoading: false });
      setSaveMessage(`Installed latest RabbitFX for ${GAMES[gameId].name} into BufferValues.`);
      setActiveTab("fixes");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setScanError(message);
      handleDownloadEvent({
        kind: "error",
        id: requestId,
        modName: requestModName,
        fileName: requestFileName,
        destinationPath,
        message,
      });
    } finally {
      setFixesLoading(false);
    }
  }

  async function handleInstallGiOrfixTexFx() {
    const gameId: GameKey = "gi";
    const modRoot = persistedSettings?.mod_paths[gameId]?.trim() ?? "";
    if (!modRoot) {
      setScanError(`No mod root configured for ${GAMES[gameId].name}.`);
      return;
    }

    const bufferValuesRoot = `${modRoot.replace(/[\\/]+$/, "")}/BufferValues`;
    setFixesLoading(true);
    setScanError(null);

    try {
      const texfxModId = parseGameBananaModId(TEXFX_URL);
      if (!texfxModId) {
        throw new Error("Could not determine TexFx mod id.");
      }

      const payload = await fetchGameBananaJson(`Mod/${texfxModId}/ProfilePage`);
      const files = extractGameBananaFiles(payload);
      const mainFile = files.find((entry) => entry.isMain && entry.isArchive)
        ?? files.find((entry) => entry.isArchive);
      if (!mainFile?.url) {
        throw new Error("No downloadable TexFx file was found.");
      }

      const texfxRequestId = `texfx-gi-${Date.now()}`;
      handleDownloadEvent({
        kind: "start",
        id: texfxRequestId,
        modName: "TexFx",
        fileName: mainFile.name,
        destinationPath: bufferValuesRoot,
      });

      const texfxResult = await invoke<{ installed_path: string; destination_path: string; preview_path: string | null }>("download_and_install_mod", {
        url: mainFile.url,
        destItemPath: bufferValuesRoot,
        modName: "TexFx",
        previewUrl: mainFile.preview,
      });

      handleDownloadEvent({
        kind: "success",
        id: texfxRequestId,
        modName: "TexFx",
        fileName: mainFile.name,
        destinationPath: texfxResult.destination_path,
        installedPath: texfxResult.installed_path,
        previewPath: texfxResult.preview_path,
      });

      const orfixSavedPath = await invoke<string>("download_file_to_folder", {
        url: toRawGithubUrl(ORFIX_URL),
        destFolder: bufferValuesRoot,
        fileName: "ORFix.ini",
      });

      const orfixApiSavedPath = await invoke<string>("download_file_to_folder", {
        url: toRawGithubUrl(ORFIX_API_URL),
        destFolder: bufferValuesRoot,
        fileName: "ORFixAPI.ini",
      });

      setSaveMessage(`Installed TexFx, ORFix.ini, and ORFixAPI.ini to ${bufferValuesRoot}.`);
      void orfixSavedPath;
      void orfixApiSavedPath;
    } catch (err) {
      setScanError(err instanceof Error ? err.message : String(err));
    } finally {
      setFixesLoading(false);
    }
  }

  async function loadModDetails(path: string) {
    const detailsPath = modPreviewFolderPath(highlightedGame, path);
    if (modDetails?.mod_path !== detailsPath) {
      setIniSection(null);
      setIniEditPath(null);
    }
    setModDetailsLoading(true);
    setModTogglePresetFeedback(null);
    setModPreviewImages([]);
    setPreviewIndex(0);
    setPreviewLoadError(false);

    try {
      const [nextDetails, images, presets] = await Promise.all([
        invoke<ModDetailSummary>("load_mod_details", { path: detailsPath }),
        invoke<string[]>("find_mod_preview_images", { path: detailsPath }),
        invoke<ModTogglePreset[]>("load_mod_toggle_presets", { modPath: detailsPath }),
      ]);
      setModDetails(nextDetails);
      setModTogglePresets(presets);
      setSelectedModTogglePresetId((current) =>
        presets.some((preset) => preset.id === current) ? current : presets[0]?.id ?? "",
      );
      setModPreviewImages(images);
      setPreviewIndex(0);

      if (images[0]) {
        void invoke<string>("load_image_data_url", { path: images[0] })
          .then((dataUrl) => {
            setPreviewDataUrl(dataUrl);
          })
          .catch(() => {
            // Fallback to convertFileSrc path if data-url prefetch fails.
          });
      }
    } finally {
      setModDetailsLoading(false);
    }
  }

  useEffect(() => {
    if (!modPreviewImages.length) {
      setPreviewIndex(0);
      setPreviewDataUrl(null);
      setPreviewLoadError(false);
      return;
    }
    if (previewIndex >= modPreviewImages.length) {
      setPreviewIndex(0);
    }
    setPreviewDataUrl(null);
    setPreviewLoadError(false);
  }, [modPreviewImages, previewIndex]);

  useEffect(() => {
    if (!filteredItems.length) {
      return;
    }

    const iconPaths = filteredItems
      .map((item) => item.icon_path)
      .filter((path): path is string => typeof path === "string" && path.length > 0)
      .filter((path) => !iconDataUrls[path]);

    if (!iconPaths.length) {
      return;
    }

    let cancelled = false;
    const chunkSize = 48;
    let cursor = 0;

    const runChunk = () => {
      if (cancelled || cursor >= iconPaths.length) {
        return;
      }

      const paths = iconPaths.slice(cursor, cursor + chunkSize);
      cursor += chunkSize;

      void invoke<Record<string, string>>("load_images_data_urls", { paths })
        .then((batch) => {
          if (cancelled || !batch || Object.keys(batch).length === 0) {
            return;
          }
          setIconDataUrls((current) => ({ ...current, ...batch }));
        })
        .finally(() => {
          if (!cancelled) {
            setTimeout(runChunk, 0);
          }
        });
    };

    runChunk();

    return () => {
      cancelled = true;
    };
  }, [filteredItems]);

  useEffect(() => {
    if (!persistedSettings) {
      return;
    }

    // Keep desktop behavior aligned with persisted settings values.
    const window = getCurrentWindow();
    void window.setSize(
      new LogicalSize(
        Math.max(800, Number(persistedSettings.window_width) || 1200),
        Math.max(600, Number(persistedSettings.window_height) || 800),
      ),
    );
    void window.setPosition(
      new LogicalPosition(
        Number(persistedSettings.window_x) <= -30000 ? 100 : (Number(persistedSettings.window_x) || 100),
        Number(persistedSettings.window_y) <= -30000 ? 100 : (Number(persistedSettings.window_y) || 100),
      ),
    );
  }, [persistedSettings?.window_width, persistedSettings?.window_height, persistedSettings?.window_x, persistedSettings?.window_y]);

  useEffect(() => {
    if (!persistedSettings) {
      return;
    }

    const window = getCurrentWindow();
    let saveTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleWindowBoundsSave = async () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
      }

      saveTimer = setTimeout(() => {
        void (async () => {
          try {
            const [size, position] = await Promise.all([window.innerSize(), window.outerPosition()]);
            const currentSettings = persistedSettingsRef.current;
            if (!currentSettings) {
              return;
            }

            const nextWidth = Math.max(800, Math.round(size.width));
            const nextHeight = Math.max(600, Math.round(size.height));
            const nextX = Math.round(position.x);
            const nextY = Math.round(position.y);

            // Windows reports minimized/off-screen positions around -32000.
            // Ignore those so we do not persist a broken restore position.
            if (nextX <= -30000 || nextY <= -30000) {
              return;
            }

            if (
              currentSettings.window_width === nextWidth
              && currentSettings.window_height === nextHeight
              && currentSettings.window_x === nextX
              && currentSettings.window_y === nextY
            ) {
              return;
            }

            await persistSettingsPatch({
              window_width: nextWidth,
              window_height: nextHeight,
              window_x: nextX,
              window_y: nextY,
            });
          } catch {
            // Ignore transient window state read/save failures.
          }
        })();
      }, 250);
    };

    let unlistenResize: (() => void) | undefined;
    let unlistenMove: (() => void) | undefined;

    void window.onResized(() => {
      void scheduleWindowBoundsSave();
    }).then((unlisten) => {
      unlistenResize = unlisten;
    });

    void window.onMoved(() => {
      void scheduleWindowBoundsSave();
    }).then((unlisten) => {
      unlistenMove = unlisten;
    });

    return () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
      }
      unlistenResize?.();
      unlistenMove?.();
    };
  }, [persistedSettings]);

  async function ensurePreviewFallback(path: string) {
    try {
      const dataUrl = await invoke<string>("load_image_data_url", { path });
      setPreviewDataUrl(dataUrl);
      setPreviewLoadError(false);
    } catch {
      setPreviewLoadError(true);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setGamePresetFeedback(null);
    void invoke<GameModPreset[]>("load_game_mod_presets", { game: highlightedGame })
      .then((presets) => {
        if (cancelled) return;
        setGamePresets(presets);
        setSelectedGamePresetId((current) =>
          presets.some((preset) => preset.id === current) ? current : presets[0]?.id ?? "",
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setGamePresetFeedback(`Could not load game presets: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [highlightedGame]);

  useEffect(() => {
    if (!persistedSettings) {
      return;
    }

    void loadGameState(highlightedGame, activeItemId);
    void loadFixes(highlightedGame);
  }, [persistedSettings, highlightedGame, activeCategory]);

  useEffect(() => {
    if (!persistedSettings?.auto_check_updates || autoUpdateChecked) {
      return;
    }

    setAutoUpdateChecked(true);
    // On startup: use cached result if fresh enough; do not auto-launch update flows.
    void handleCheckForUpdates({ silentUpToDate: true, autoPrompt: false, force: false });
  }, [persistedSettings?.auto_check_updates, autoUpdateChecked]);

  const processDroppedPaths = useCallback(async (
    paths: string[],
    position?: { x?: number; y?: number },
  ) => {
    if (paths.length === 0) {
      return;
    }

    let targetMods = itemModsRef.current;
    let targetItemId = targetMods?.item_id ?? null;

    if (!targetMods) {
      const inventory = inventoryRef.current;
      const category = activeCategoryRef.current;
      const matchedByPosition = findDropTargetItemByPosition(
        inventory,
        category,
        position,
      );
      const matchedItem = matchedByPosition ?? findBestDropTargetItem(
        inventory,
        category,
        paths,
      );
      const settings = persistedSettingsRef.current;
      const game = highlightedGameRef.current;
      const modRoot = settings?.mod_paths?.[game] ?? "";

      if (matchedItem && modRoot) {
        try {
          targetMods = await invoke<ItemModsSummary>("load_item_mods", {
            game,
            category,
            itemId: matchedItem.id,
            itemName: matchedItem.name,
            modRoot,
          });
          setItemMods(targetMods);
          setActiveItemId(matchedItem.id);
          setManagerCharacterView("workspace");
          targetItemId = matchedItem.id;
          setDragDropMsg(
            matchedByPosition
              ? `Dropped on ${matchedItem.name}. Importing there.`
              : `Auto-selected ${matchedItem.name} from dropped folder name.`,
          );
        } catch {
          setDragDropMsg("Could not auto-select an item. Select a character or item first, then drop mod folders.");
          return;
        }
      } else {
        setDragDropMsg("Select a character or item first, then drop mod folders onto the app.");
        return;
      }
    }

    let imported = 0;
    const errors: string[] = [];
    for (const p of paths) {
      try {
        await invoke<string>("import_mod_folder", {
          destItemPath: targetMods.path,
          sourcePath: p,
        });
        imported++;
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    if (errors.length > 0) {
      setDragDropMsg(errors.join(" | "));
    } else {
      setDragDropMsg(`Imported ${imported} mod folder${imported !== 1 ? "s" : ""}.`);
    }

    await loadGameState(highlightedGameRef.current, targetItemId ?? targetMods.item_id);
  }, [loadGameState]);

  useEffect(() => {
    type DropPayload = {
      type: "enter" | "over" | "drop" | "leave";
      paths?: string[];
      position?: { x?: number; y?: number };
    };

    const handlePayload = (payload: DropPayload) => {
      const { type } = payload;
      if (type === "enter" || type === "over") {
        setIsDraggingOver(true);
      } else if (type === "leave") {
        setIsDraggingOver(false);
      } else if (type === "drop") {
        setIsDraggingOver(false);
        const paths: string[] = payload.paths ?? [];
        if (paths.length === 0) {
          setDragDropMsg("Drop detected, but no folder paths were provided by the OS.");
          return;
        }
        void processDroppedPaths(paths, payload.position);
      }
    };

    let unlistenWindow: (() => void) | undefined;
    let unlistenWebview: (() => void) | undefined;

    getCurrentWindow()
      .onDragDropEvent((event) => {
        handlePayload(event.payload as DropPayload);
      })
      .then((fn) => {
        unlistenWindow = fn;
      })
      .catch(() => {});

    getCurrentWebview()
      .onDragDropEvent((event) => {
        handlePayload(event.payload as DropPayload);
      })
      .then((fn) => {
        unlistenWebview = fn;
      })
      .catch(() => {});

    return () => {
      unlistenWindow?.();
      unlistenWebview?.();
    };
  }, [processDroppedPaths]);

  async function handleSaveGamePreset() {
    const modRoot = persistedSettings?.mod_paths[highlightedGame]?.trim();
    if (!modRoot || !gamePresetName.trim()) return;
    setGamePresetBusy(true);
    setGamePresetFeedback(null);
    try {
      const preset = await invoke<GameModPreset>("save_game_mod_preset", {
        game: highlightedGame,
        modRoot,
        name: gamePresetName.trim(),
      });
      setGamePresets((current) => [
        ...current.filter((entry) => entry.id !== preset.id),
        preset,
      ]);
      setSelectedGamePresetId(preset.id);
      setGamePresetFeedback(`Saved "${preset.name}" (${preset.mods.length} mods).`);
    } catch (err) {
      setGamePresetFeedback(`Could not save preset: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGamePresetBusy(false);
    }
  }

  async function handleApplyGamePreset() {
    const modRoot = persistedSettings?.mod_paths[highlightedGame]?.trim();
    if (!modRoot || !selectedGamePresetId) return;
    const preset = gamePresets.find((entry) => entry.id === selectedGamePresetId);
    if (!preset) return;
    if (!window.confirm(`Load "${preset.name}" for all ${GAMES[highlightedGame].name} mods? Mods not in the preset will be disabled.`)) {
      return;
    }
    setGamePresetBusy(true);
    setGamePresetFeedback(null);
    try {
      const changed = await invoke<number>("apply_game_mod_preset", {
        game: highlightedGame,
        modRoot,
        presetId: preset.id,
      });
      await refresh();
      setGamePresetFeedback(`Loaded "${preset.name}" (${changed} mods changed).`);
    } catch (err) {
      setGamePresetFeedback(`Could not load preset: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGamePresetBusy(false);
    }
  }

  async function handleDeleteGamePreset() {
    const preset = gamePresets.find((entry) => entry.id === selectedGamePresetId);
    if (!preset) return;
    setGamePresetBusy(true);
    setGamePresetFeedback(null);
    try {
      await invoke("delete_game_mod_preset", { id: preset.id });
      const remaining = gamePresets.filter((entry) => entry.id !== preset.id);
      setGamePresets(remaining);
      setSelectedGamePresetId(remaining[0]?.id ?? "");
      setGamePresetFeedback(`Deleted "${preset.name}".`);
    } catch (err) {
      setGamePresetFeedback(`Could not delete preset: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGamePresetBusy(false);
    }
  }

  async function handleSaveModTogglePreset() {
    if (!modDetails?.mod_path || !modTogglePresetName.trim()) return;
    setModTogglePresetBusy(true);
    setModTogglePresetFeedback(null);
    try {
      const preset = await invoke<ModTogglePreset>("save_mod_toggle_preset", {
        modPath: modDetails.mod_path,
        gameModRoot: persistedSettings?.mod_paths[highlightedGame] ?? null,
        name: modTogglePresetName.trim(),
      });
      setModTogglePresets((current) => [
        ...current.filter((entry) => entry.id !== preset.id),
        preset,
      ]);
      setSelectedModTogglePresetId(preset.id);
      setModTogglePresetFeedback(`Saved "${preset.name}".`);
    } catch (err) {
      setModTogglePresetFeedback(`Could not save toggle preset: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setModTogglePresetBusy(false);
    }
  }

  async function handleApplyModTogglePreset() {
    if (!modDetails?.mod_path || !selectedModTogglePresetId) return;
    setModTogglePresetBusy(true);
    setModTogglePresetFeedback(null);
    try {
      await invoke<number>("apply_mod_toggle_preset", {
        modPath: modDetails.mod_path,
        gameModRoot: persistedSettings?.mod_paths[highlightedGame] ?? null,
        presetId: selectedModTogglePresetId,
      });
      await loadModDetails(modDetails.mod_path);
      setModTogglePresetFeedback("Loaded preset values from d3dx_user.ini.");
    } catch (err) {
      setModTogglePresetFeedback(`Could not load toggle preset: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setModTogglePresetBusy(false);
    }
  }

  async function handleDeleteModTogglePreset() {
    const preset = modTogglePresets.find((entry) => entry.id === selectedModTogglePresetId);
    if (!preset) return;
    setModTogglePresetBusy(true);
    setModTogglePresetFeedback(null);
    try {
      await invoke("delete_mod_toggle_preset", { id: preset.id });
      const remaining = modTogglePresets.filter((entry) => entry.id !== preset.id);
      setModTogglePresets(remaining);
      setSelectedModTogglePresetId(remaining[0]?.id ?? "");
      setModTogglePresetFeedback(`Deleted "${preset.name}".`);
    } catch (err) {
      setModTogglePresetFeedback(`Could not delete toggle preset: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setModTogglePresetBusy(false);
    }
  }

  async function handleSaveIni() {
    if (!iniEditPath || !iniSection) return;
    const modPath = modDetails?.mod_path;
    setIniSaving(true);
    setIniSaveMsg(null);
    try {
      await invoke("save_ini_value", {
        iniPath: iniEditPath,
        section: iniSection,
        newKey: iniEditKey,
        newBack: iniEditBack.trim() || null,
      });
      setIniSaveMsg("Saved.");
      // Reload to reflect the written values
      if (modPath) {
        await loadModDetails(modPath);
      }
    } catch (err) {
      setIniSaveMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIniSaving(false);
    }
  }

  async function handleBatchToggle(enable: boolean) {
    if (!itemMods?.path) return;
    setBatchToggling(true);
    setScanError(null);
    try {
      await invoke<number>("batch_toggle_mods", { itemPath: itemMods.path, enable });
      await loadGameState(highlightedGame, activeItemId);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : String(err));
    } finally {
      setBatchToggling(false);
    }
  }

  async function handleGameSelect(gameId: GameKey) {
    setActiveGame(gameId);
    if (gameId !== highlightedGame) {
      setActiveCategory("characters");
      setManagerCharacterView("grid");
      setActiveItemId(null);
      setItemMods(null);
      setModDetails(null);
      setModPreviewImages([]);
    }
    setActiveItemId(null);
    setItemMods(null);
    setModDetails(null);
    updateDraftSettings((current) => ({ ...current, last_selected_game: gameId }));

    try {
      await persistSettingsPatch({ last_selected_game: gameId });
    } catch (error) {
      setSaveMessage(`Failed to save selected game: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function handleCategorySelect(category: CategoryKey) {
    setActiveCategory(category);
    setActiveItemId(null);
    setItemMods(null);
    setModDetails(null);
    setItemSearch("");
    setManagerCharacterView(category === "characters" ? "grid" : "workspace");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleToggleMod(path: string) {
    if (!itemMods) {
      return;
    }

    setTogglePath(path);

    try {
      await invoke<string>("toggle_mod_folder", { game: highlightedGame, path });
      await loadGameState(highlightedGame, itemMods.item_id, { showItemLoading: false });
    } catch (toggleError) {
      setScanError(toggleError instanceof Error ? toggleError.message : String(toggleError));
    } finally {
      setTogglePath(null);
    }
  }

  async function handleRenameMod(modPath: string) {
    const nextName = renameModInput.trim();
    if (!nextName || !itemMods) {
      return;
    }

    setRenameModBusy(true);
    setScanError(null);

    try {
      const renamedPath = await invoke<string>("rename_mod_folder", {
        path: modPath,
        newName: nextName,
      });

      await loadGameState(highlightedGame, itemMods.item_id, { showItemLoading: false });

      if (modDetails?.mod_path === modPath) {
        await loadModDetails(renamedPath);
      }

      setRenamingModPath(null);
      setRenameModInput("");
    } catch (err) {
      setScanError(err instanceof Error ? err.message : String(err));
    } finally {
      setRenameModBusy(false);
    }
  }

  async function handleSyncPersistSwapkeys(modPath: string) {
    setSyncingPersistPath(modPath);
    setScanError(null);
    setPersistSyncFeedback((current) => {
      const next = { ...current };
      delete next[modPath];
      return next;
    });

    try {
      const updatedFiles = await invoke<number>("sync_global_persist_for_mod", {
        modPath,
        gameModRoot: currentModRoot,
      });
      if (updatedFiles > 0) {
        setSaveMessage(`Toggles saved in ${updatedFiles} ini file(s).`);
      }
      setPersistSyncFeedback((current) => ({
        ...current,
        [modPath]: {
          message: updatedFiles > 0 ? `Saved ${updatedFiles} ini file(s).` : "No changes needed.",
          kind: updatedFiles > 0 ? "saved" : "unchanged",
        },
      }));
      if (itemMods) {
        await loadModDetails(modPath);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setScanError(message);
      setPersistSyncFeedback((current) => ({
        ...current,
        [modPath]: {
          message,
          kind: "error",
        },
      }));
    } finally {
      setSyncingPersistPath(null);
    }
  }

  async function handleAddPreview(modPath: string) {
    setPreviewCopyingPath(modPath);
    setScanError(null);

    try {
      const picked = await open({
        multiple: false,
        directory: false,
        title: "Select preview image",
        defaultPath: currentModRoot || undefined,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] }],
      });

      if (!picked) {
        return;
      }

      const imagePath = Array.isArray(picked) ? (picked[0] ?? "") : picked;
      if (!imagePath) {
        return;
      }

      const previewPath = await invoke<string>("copy_mod_preview_image", {
        modPath: modPreviewFolderPath(highlightedGame, modPath),
        imagePath,
      });

      setSaveMessage(`Copied preview to ${previewPath}.`);
      if (modDetails?.mod_path === modPreviewFolderPath(highlightedGame, modPath)) {
        await loadModDetails(modPath);
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewCopyingPath(null);
    }
  }

  async function handleToggleFavorite(itemId: string) {
    setFavoriteItemId(itemId);

    try {
      await invoke<boolean>("toggle_item_favorite", {
        game: highlightedGame,
        itemId,
      });
      if (activeCategory === "characters" && managerCharacterView === "grid") {
        await loadGameState(highlightedGame, null, { showItemLoading: false });
      } else {
        await loadGameState(highlightedGame, activeItemId, { showItemLoading: false });
      }
    } catch (favoriteError) {
      setScanError(favoriteError instanceof Error ? favoriteError.message : String(favoriteError));
    } finally {
      setFavoriteItemId(null);
    }
  }

  async function handleSaveSettings() {
    if (!draftSettings) {
      return;
    }

    const previousModPaths = persistedSettings?.mod_paths;
    const nextModPaths = draftSettings.mod_paths;

    setSavingSettings(true);
    setSaveMessage(null);

    try {
      await invoke<string>("save_legacy_settings", {
        baseDir: state?.legacy_install?.base_dir ?? null,
        settings: draftSettings,
      });

      const scaffoldNotes: string[] = [];

      if (previousModPaths) {
        for (const gameId of GAME_ORDER) {
          const oldPath = (previousModPaths[gameId] ?? "").trim();
          const newPath = (nextModPaths[gameId] ?? "").trim();
          if (!newPath || newPath === oldPath) {
            continue;
          }

          const approve = window.confirm(
            `Create ${GAMES[gameId].name} folder scaffold in this mod path now?\n\n${newPath}`,
          );
          if (!approve) {
            continue;
          }

          try {
            const created = await invoke<number>("create_mod_folder_scaffold", {
              game: gameId,
              modRoot: newPath,
            });
            scaffoldNotes.push(`${GAMES[gameId].name}: created ${created} folders`);
          } catch (err) {
            scaffoldNotes.push(
              `${GAMES[gameId].name}: scaffold failed (${err instanceof Error ? err.message : String(err)})`,
            );
          }
        }
      }

      setSaveMessage(
        scaffoldNotes.length
          ? `Settings saved. ${scaffoldNotes.join(" | ")}`
          : "Settings saved.",
      );
      void invoke<string | null>("apply_dev_window_icon")
        .then((path) => {
          setDevIconStatus(path ? `Applied icon: ${path}` : "No mm icon file found in app/icons or app/icon.");
        })
        .catch((err) => {
          setDevIconStatus(`Icon apply failed: ${err instanceof Error ? err.message : String(err)}`);
        });
      await refresh();
    } catch (saveError) {
      setSaveMessage(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleInstallerSetup() {
    setSavingSettings(true);
    setSaveMessage(null);

    try {
      const info = await invoke<{
        available: boolean;
        latest_tag: string;
        app_latest_tag?: string;
        resources_latest_tag?: string;
        resources_url: string | null;
        exe_url: string | null;
        updater_url: string | null;
      }>("check_for_updates", { force: false });

      if (!info.updater_url || !info.resources_url) {
        setSaveMessage("Install setup failed: release assets for updater/resources are incomplete.");
        return;
      }

      const selectedDir = await pickFolder(state?.legacy_install?.base_dir ?? undefined);
      if (!selectedDir) {
        setSaveMessage("Install setup cancelled.");
        return;
      }

      const createDesktopShortcut = window.confirm("Create a desktop shortcut for Mod Manager v2?");

      const installedPath = await invoke<string>("bootstrap_installation", {
        installDir: selectedDir,
        updaterUrl: info.updater_url,
        resourcesUrl: info.resources_url,
        appTag: info.app_latest_tag ?? info.latest_tag,
        resourcesTag: info.resources_latest_tag ?? null,
        createDesktopShortcutFlag: createDesktopShortcut,
        gameModPaths: null,
      });

      setSaveMessage(`Installation bootstrap completed at ${installedPath}.`);
      await refresh();
    } catch (err) {
      setSaveMessage(`Install setup failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSetupComplete() {
    // Persist a baseline settings file so first-run detection stops forcing the wizard.
    if (state?.needs_setup) {
      try {
        await invoke<string>("save_legacy_settings", {
          baseDir: state.legacy_install?.base_dir ?? null,
          settings: state.settings,
        });
      } catch {
        // Best-effort: still try to continue to the manager UI.
      }
    }

    await refresh();
  }

  async function handleCreateDesktopShortcut() {
    setSavingSettings(true);
    setSaveMessage(null);

    try {
      const shortcutPath = await invoke<string>("create_shortcut_from_settings", {
        baseDir: state?.legacy_install?.base_dir ?? null,
      });
      try {
        const iconPath = await invoke<string | null>("apply_dev_window_icon");
        setDevIconStatus(iconPath ? `Applied icon: ${iconPath}` : "No mm icon file found in app/icons or app/icon.");
        setSaveMessage(`Desktop shortcut created at ${shortcutPath}.`);
      } catch (iconError) {
        const message = iconError instanceof Error ? iconError.message : String(iconError);
        setDevIconStatus(`Icon apply failed: ${message}`);
        setSaveMessage(`Desktop shortcut created at ${shortcutPath}, but icon refresh failed: ${message}`);
      }
    } catch (err) {
      setSaveMessage(`Create shortcut failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleRefreshAppIcon() {
    try {
      const iconStatus = await invoke<string | null>("apply_dev_window_icon");
      setDevIconStatus(iconStatus ? `Applied icon: ${iconStatus}` : "Bundled default icon restored.");
    } catch (err) {
      setDevIconStatus(`Icon apply failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleMigrateLegacyInstall() {
    if (!window.confirm(L.migrateInstallConfirm)) return;

    setSavingSettings(true);
    setSaveMessage(null);
    try {
      if (draftSettings) {
        await invoke<string>("save_legacy_settings", {
          baseDir: state?.legacy_install?.base_dir ?? null,
          settings: draftSettings,
        });
      }
      const target = await invoke<string>("migrate_legacy_install");
      setSaveMessage(`Installation moved to ${target}. Restarting from the new location...`);
    } catch (err) {
      setSaveMessage(`Migration failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleInstallDownloadedFile() {
    let archive: string | null = null;
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: language === "de" ? "Heruntergeladenes Archiv auswählen" : "Select downloaded archive",
        filters: [{ name: "Archives", extensions: ["zip", "7z", "rar", "001"] }],
      });
      archive = typeof selected === "string" ? selected : selected?.[0] ?? null;
    } catch (err) {
      setDownloadInstallError(err instanceof Error ? err.message : String(err));
      return;
    }
    if (!archive) return;

    let destination: string | null = null;
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: language === "de" ? "Installationsordner auswählen" : "Select install destination folder",
        defaultPath: currentModRoot || undefined,
      });
      destination = typeof selected === "string" ? selected : selected?.[0] ?? null;
    } catch (err) {
      setDownloadInstallError(err instanceof Error ? err.message : String(err));
      return;
    }
    if (!destination) return;

    let previewImage: string | null = null;
    const archiveFolder = archive.slice(0, Math.max(archive.lastIndexOf("\\"), archive.lastIndexOf("/")));
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: language === "de" ? "Optionales Vorschaubild auswählen" : "Optional: Select preview image",
        defaultPath: archiveFolder || undefined,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] }],
      });
      previewImage = typeof selected === "string" ? selected : selected?.[0] ?? null;
    } catch (err) {
      setDownloadInstallError(err instanceof Error ? err.message : String(err));
      return;
    }

    const fileName = archive.split(/[\\/]/).pop() || "download.zip";
    const modName = fileName.replace(/\.(?:zip|7z|rar)?\.001$/i, "").replace(/\.(zip|7z|rar)$/i, "") || "Downloaded Mod";
    const requestId = `local-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    setDownloadInstallError(null);
    setInstallingDownloadedFile(true);
    handleDownloadEvent({
      kind: "start",
      source: "manager",
      id: requestId,
      modName,
      fileName,
      destinationPath: destination,
    });

    try {
      const result = await invoke<{
        installed_path: string;
        destination_path: string;
        preview_path: string | null;
      }>("install_local_archive_mod", {
        archivePath: archive,
        destItemPath: destination,
        modName,
        previewUrl: previewImage,
      });
      handleDownloadEvent({
        kind: "success",
        source: "manager",
        id: requestId,
        modName,
        fileName,
        destinationPath: result.destination_path,
        installedPath: result.installed_path,
        previewPath: result.preview_path,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setDownloadInstallError(message);
      handleDownloadEvent({
        kind: "error",
        source: "manager",
        id: requestId,
        modName,
        fileName,
        destinationPath: destination,
        message,
      });
    } finally {
      setInstallingDownloadedFile(false);
    }
  }

  async function handleCreateAllMissingFolders() {
    setSavingSettings(true);
    setSaveMessage(null);

    try {
      const result = await invoke<{
        total_created: number;
        configured_games: number;
        results: Record<string, { path?: string; created?: number; error?: string }>;
      }>("create_missing_folders_all_paths");

      const errorEntries = Object.entries(result.results ?? {}).filter(([, entry]) => Boolean(entry?.error));
      if (errorEntries.length > 0) {
        const details = errorEntries
          .map(([game, entry]) => `${game}: ${entry.error ?? "unknown error"}`)
          .join(" | ");
        setSaveMessage(
          `Created ${result.total_created} folders across ${result.configured_games} configured game paths. Errors: ${details}`,
        );
      } else {
        setSaveMessage(
          `Created ${result.total_created} missing folders across ${result.configured_games} configured game paths.`,
        );
      }

      await refresh();
    } catch (err) {
      setSaveMessage(`Create missing folders failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleCleanCharacterMods() {
    if (!currentModRoot.trim()) {
      setSaveMessage(L.noConfiguredModFolder);
      return;
    }

    const confirmed = window.confirm(
      language === "de"
        ? `Alle Ordner aus ${currentModRoot}\\characters, deren Namen nicht mit einer ID in der Charakterliste für ${GAMES[highlightedGame].name} übereinstimmen, nach ${currentModRoot} verschieben? Der gesamte Ordnerinhalt wird mitverschoben. Bei Namenskonflikten wird ein neuer eindeutiger Zielordner verwendet.`
        : `Move every folder from ${currentModRoot}\\characters whose name does not match an ID in the ${GAMES[highlightedGame].name} character list into ${currentModRoot}? All nested contents will move with it. If a destination name already exists, a unique destination folder will be used.`,
    );
    if (!confirmed) {
      return;
    }

    setSavingSettings(true);
    setSaveMessage(null);
    try {
      const result = await invoke<{
        moved: string[];
        failures: string[];
      }>("cleanup_character_mods", {
        game: highlightedGame,
        modRoot: currentModRoot,
      });
      const movedDetails = result.moved.slice(0, 5);
      const remainingMoved = result.moved.length - movedDetails.length;
      const message = [
        language === "de"
          ? `${result.moved.length} Ordner verschoben.`
          : `Moved ${result.moved.length} folder${result.moved.length === 1 ? "" : "s"}.`,
        movedDetails.length > 0
          ? `${language === "de" ? "Verschoben" : "Moved"}: ${movedDetails.join(", ")}${remainingMoved > 0 ? `, ${language === "de" ? `und ${remainingMoved} weitere` : `and ${remainingMoved} more`}` : ""}.`
          : "",
        result.failures.length > 0
          ? `${language === "de" ? "Fehler" : "Errors"}: ${result.failures.join(" | ")}`
          : "",
      ].filter(Boolean).join(" ");
      setSaveMessage(message);
      await loadGameState(highlightedGame, activeItemId);
    } catch (err) {
      setSaveMessage(`Character folder cleanup failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleThemeChange(nextThemeValue: string) {
    const nextTheme = normalizeTheme(nextThemeValue);
    const baseSettings = draftSettings ?? persistedSettings;
    if (!baseSettings) {
      return;
    }

    const nextSettings: Settings = {
      ...baseSettings,
      theme: nextTheme,
    };

    setDraftSettings(nextSettings);
    setSaveMessage(null);
    setThemeSaving(true);

    try {
      await invoke<string>("save_legacy_settings", {
        baseDir: state?.legacy_install?.base_dir ?? null,
        settings: nextSettings,
      });

      setState((current) => (current ? { ...current, settings: nextSettings } : current));
      setSaveMessage(`Theme set to ${nextTheme}.`);
    } catch (saveError) {
      setSaveMessage(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setThemeSaving(false);
    }
  }

  async function handleRunFix(scriptName: string) {
    if (!activeScriptTarget) {
      setSaveMessage("Configure a script target before running fixes.");
      return;
    }

    setRunningFix(scriptName);

    try {
      const launchedInConsole = await invoke<boolean>("run_fix_script", {
        game: highlightedGame,
        scriptName,
        targetPath: activeScriptTarget,
      });
      setSaveMessage(`${scriptName}: ${launchedInConsole ? L.runInConsole : L.runAsGui}`);
    } catch (runError) {
      setSaveMessage(runError instanceof Error ? runError.message : String(runError));
    } finally {
      setRunningFix(null);
    }
  }

  async function handleLaunchFixFromSource(scriptName: string) {
    setLaunchingFixSource(scriptName);

    try {
      const launchedInConsole = await invoke<boolean>("launch_fix_script_source", {
        game: highlightedGame,
        scriptName,
      });
      setSaveMessage(`${scriptName}: ${launchedInConsole ? L.runInConsole : L.launchExternally}`);
    } catch (launchError) {
      setSaveMessage(launchError instanceof Error ? launchError.message : String(launchError));
    } finally {
      setLaunchingFixSource(null);
    }
  }

  async function handleOpenInExplorer(path: string) {
    try {
      await invoke("open_in_explorer", { path });
    } catch {
      // best-effort
    }
  }

  async function handleImportMod() {
    if (!importSource.trim() || !itemMods) return;
    setImportingMod(true);
    setScanError(null);
    try {
      await invoke<string>("import_mod_folder", {
        destItemPath: itemMods.path,
        sourcePath: importSource.trim(),
      });
      setImportSource("");
      await loadGameState(highlightedGame, itemMods.item_id);
    } catch (importError) {
      setScanError(importError instanceof Error ? importError.message : String(importError));
    } finally {
      setImportingMod(false);
    }
  }

  async function handleAddCharacter() {
    if (!addCharId.trim() || !addCharName.trim()) return;
    setAddingChar(true);
    setScanError(null);
    try {
      await invoke("add_custom_character", {
        game: highlightedGame,
        id: addCharId.trim(),
        name: addCharName.trim(),
      });
      setAddCharId("");
      setAddCharName("");
      setAddCharFormOpen(false);
      await loadGameState(highlightedGame, addCharId.trim());
    } catch (addError) {
      setScanError(addError instanceof Error ? addError.message : String(addError));
    } finally {
      setAddingChar(false);
    }
  }

  async function handleRemoveCharacter(itemId: string) {
    setRemovingCharId(itemId);
    setScanError(null);
    try {
      await invoke("remove_custom_character", { game: highlightedGame, id: itemId });
      if (activeItemId === itemId) {
        setActiveItemId(null);
        setItemMods(null);
        setModDetails(null);
      }
      await loadGameState(highlightedGame, activeItemId ?? undefined);
    } catch (removeError) {
      setScanError(removeError instanceof Error ? removeError.message : String(removeError));
    } finally {
      setRemovingCharId(null);
    }
  }

  async function handleCheckForUpdates(options?: { autoPrompt?: boolean; silentUpToDate?: boolean; force?: boolean }) {
    setUpdateChecking(true);
    if (!options?.silentUpToDate) {
      setUpdateMsg(null);
    }
    try {
      const info = await invoke<{
        available: boolean;
        current_version: string;
        latest_tag: string;
        app_update_available?: boolean;
        app_current_version?: string;
        app_latest_tag?: string;
        resources_update_available?: boolean;
        resources_current_version?: string;
        resources_latest_tag?: string;
        resources_url: string | null;
        exe_url: string | null;
        updater_url: string | null;
        app_release_notes?: string;
        resources_release_notes?: string;
      }>("check_for_updates", { force: options?.force ?? false });

      // Keep local updater binary in sync with the latest release payload.
      if (info.updater_url) {
        void invoke("download_and_replace_updater", { url: info.updater_url }).catch(() => {});
      }

      setUpdateInfo(info);
      if (!info.available && !options?.silentUpToDate) {
        setUpdateMsg(
          `Already up to date (App v${info.app_current_version ?? info.current_version}, Resources v${info.resources_current_version ?? "unknown"}).`,
        );
      } else if (info.available && !options?.autoPrompt) {
        setUpdateMsg(
          `Update available: App v${info.app_latest_tag ?? info.latest_tag} | Resources v${info.resources_latest_tag ?? "?"}.`,
        );
      }

      if (info.available && options?.autoPrompt) {
        if (info.resources_update_available) {
          const approveResources = window.confirm(
            `New resources version v${info.resources_latest_tag ?? "?"} is available. Download now?`,
          );
          if (approveResources) {
            await handleDownloadUpdate(info);
          }
        }
        if (info.app_update_available) {
          const approveApp = window.confirm(
            `New app version v${info.app_latest_tag ?? info.latest_tag} is available. Download and launch updater now?`,
          );
          if (approveApp) {
            await handleLaunchAppUpdater(info);
          }
        }
      }
    } catch (err) {
      setUpdateMsg(`Check failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUpdateChecking(false);
    }
  }

  async function handleDownloadUpdate(infoOverride?: {
    resources_url: string | null;
    latest_tag?: string;
    resources_latest_tag?: string;
    resources_release_notes?: string;
    updater_url?: string | null;
  }) {
    const info = infoOverride ?? updateInfo;
    if (!info?.resources_url) return;

    const resourceTag = info.resources_latest_tag ?? info.latest_tag ?? "latest";
    const approve = window.confirm(
      `Download resources update v${resourceTag} now?\n\nStock fixes will be replaced by the updated set. Custom fixes will be kept.`,
    );
    if (!approve) {
      return;
    }

    setUpdateDownloading(true);
    setUpdateMsg("Downloading resources update… The app will remain available while it completes.");
    try {
      const result = await invoke<string>("download_and_update_resources", {
        url: info.resources_url,
        latestTag: resourceTag,
        releaseNotes: info.resources_release_notes ?? "",
        updaterUrl: info.updater_url ?? null,
      });
      setUpdateMsg(`Resources updated to v${resourceTag} at ${result}.`);
      setChangelog({
        title: "Resources update",
        tag: resourceTag,
        notes: info.resources_release_notes ?? "",
      });
      setUpdateInfo(null);
      await refresh();
    } catch (err) {
      setUpdateMsg(`Update failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUpdateDownloading(false);
    }
  }

  async function handleLaunchAppUpdater(infoOverride?: {
    updater_url: string | null;
    exe_url?: string | null;
    latest_tag?: string;
    app_latest_tag?: string;
    app_release_notes?: string;
  }) {
    const info = infoOverride ?? updateInfo;
    const targetVersion = info?.app_latest_tag ?? info?.latest_tag ?? "?";
    const approve = window.confirm(`Launch updater to install app update v${targetVersion} now?`);
    if (!approve) {
      return;
    }

    setUpdateDownloading(true);
    setUpdateMsg(null);
    try {
      await invoke("mark_app_update_seen", {
        latestTag: targetVersion,
        releaseNotes: info?.app_release_notes ?? "",
      });

      if (info?.updater_url) {
        try {
          const updaterPath = await invoke<string>("download_and_launch_updater", {
            url: info.updater_url,
            appUrl: info.exe_url ?? null,
            appTag: targetVersion,
            updaterUrl: info.updater_url,
            managerPid: null,
          });
          setUpdateMsg(`Updater launched from ${updaterPath}. Closing app for update...`);
          try {
            await invoke("exit_for_update");
          } catch {
            // Fallback if forced exit command is unavailable.
            setTimeout(() => { void getCurrentWindow().close(); }, 150);
            setTimeout(() => { void getCurrentWindow().destroy(); }, 650);
          }
          return;
        } catch {
          // Fall through to local updater launch.
        }
      }

      const localUpdaterPath = await invoke<string>("launch_local_updater", {
        appUrl: (info as { exe_url?: string | null } | null)?.exe_url ?? null,
        appTag: targetVersion,
        updaterUrl: info?.updater_url ?? null,
        managerPid: null,
      });
      setUpdateMsg(`Updater launched from ${localUpdaterPath}. Closing app for update...`);
      try {
        await invoke("exit_for_update");
      } catch {
        setTimeout(() => { void getCurrentWindow().close(); }, 150);
        setTimeout(() => { void getCurrentWindow().destroy(); }, 650);
      }
    } catch (err) {
      setUpdateMsg(`App update launch failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUpdateDownloading(false);
    }
  }

  function handleDownloadEvent(payload: DownloadEventPayload) {
    const source = payload.source ?? "manager";
    const resolvedStatus: DownloadRecord["status"] = payload.kind === "success"
      ? "done"
      : payload.kind === "error"
        ? "error"
        : "downloading";

    if (payload.kind === "start") {
      setLastDownloadFolder(payload.destinationPath);
      setDownloadRecords((current) => [
        {
          id: payload.id,
          source,
          status: resolvedStatus,
          modName: payload.modName,
          fileName: payload.fileName,
          destinationPath: payload.destinationPath,
          startedAt: Date.now(),
        },
        ...current,
      ]);
      return;
    }

    setDownloadRecords((current) => {
      let found = false;
      let finalRecord: DownloadRecord | null = null;
      const next = current.map((entry) => {
        if (entry.id !== payload.id) {
          return entry;
        }
        found = true;
        finalRecord = {
          ...entry,
          source: entry.source ?? source,
          status: resolvedStatus,
          destinationPath: payload.destinationPath,
          installedPath: payload.installedPath ?? entry.installedPath,
          previewPath: payload.previewPath ?? entry.previewPath,
          message: payload.message,
          finishedAt: Date.now(),
        };
        return finalRecord;
      });

      if (!found) {
        finalRecord = {
          id: payload.id,
          source,
          status: resolvedStatus,
          modName: payload.modName,
          fileName: payload.fileName,
          destinationPath: payload.destinationPath,
          installedPath: payload.installedPath,
          previewPath: payload.previewPath,
          message: payload.message,
          startedAt: Date.now(),
          finishedAt: Date.now(),
        };
      }

      if (finalRecord) {
        void persistDownloadLogEntry(finalRecord);
      }

      return found ? next : [finalRecord as DownloadRecord, ...next];
    });
  }

  async function persistDownloadLogEntry(record: DownloadRecord): Promise<void> {
    try {
      await invoke("append_download_log_entry", { entry: record });
    } catch {
      // Best-effort persistence; failing to log a download history entry isn't fatal.
    }
  }

  function renderGameCard(gameId: GameKey) {
    const game = GAMES[gameId];
    const identity = GAME_CARD_IDENTITIES[gameId];
    const modPath = persistedSettings?.mod_paths[gameId] ?? "";
    const isSelected = persistedSettings?.last_selected_game === gameId;
    const isActive = highlightedGame === gameId;
    const categorySummary = gameScans[gameId] ?? null;

    return (
      <button
        key={gameId}
        type="button"
        onClick={() => {
          void handleGameSelect(gameId);
        }}
        className={clsx(
          "group text-left rounded-[22px] border border-white/12 bg-white/6 p-4 shadow-[0_16px_44px_rgba(4,7,22,0.24)] backdrop-blur-sm transition-transform duration-300 hover:-translate-y-0.5",
          isSelected && "ring-1 ring-white/30",
          isActive && "border-white/30 bg-white/10",
        )}
        style={{
          backgroundImage: `${identity.overlay}, linear-gradient(135deg, ${game.accent}24, rgba(255,255,255,0.04) 55%)`,
          boxShadow: isActive
            ? `0 18px 46px ${alphaColor(game.accent, 0.22, "rgba(15,23,42,0.22)")}`
            : `0 16px 44px ${alphaColor(game.accent, 0.1, "rgba(4,7,22,0.24)")}`,
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.24em] text-slate-300/70">{game.shortLabel}</p>
            <h2 className="mt-1.5 text-lg font-semibold text-white">{game.name}</h2>
            <p className="mt-1 text-[11px] uppercase tracking-[0.18em] text-slate-300/55">{identity.tagline}</p>
          </div>
          <span
            className="inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2.5 text-[11px] font-semibold text-slate-950"
            style={{ backgroundColor: game.accent }}
          >
            {game.shortLabel}
          </span>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <span
            className="rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/92"
            style={{
              borderColor: alphaColor(game.accent, 0.34, "rgba(255,255,255,0.2)"),
              backgroundColor: alphaColor(game.accent, 0.12, "rgba(255,255,255,0.06)"),
            }}
          >
            {identity.badge}
          </span>
          <span className="text-[10px] uppercase tracking-[0.18em] text-slate-400/80">
            {categorySummary?.total_items ?? 0} items tracked
          </span>
        </div>

        <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/35 p-3">
          <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-slate-400">
            <FolderTree className="h-3.5 w-3.5" />
            Mod Root
          </div>
          <p className="mt-2 break-all font-mono text-xs text-slate-100/88">
            {modPath || "Not configured yet"}
          </p>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl border border-white/8 bg-white/4 px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-400">Enabled</p>
            <p className="mt-1 font-semibold text-white">{categorySummary?.enabled_mods ?? 0}</p>
          </div>
          <div className="rounded-xl border border-white/8 bg-white/4 px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.18em] text-slate-400">Status</p>
            <p className="mt-1 font-semibold text-white">{isActive ? "Inspecting" : isSelected ? "Current" : "Available"}</p>
          </div>
        </div>
      </button>
    );
  }

  if (state?.needs_setup) {
    return <SetupWizard state={state} onComplete={() => { void handleSetupComplete(); }} />;
  }

  return (
    <main
      className={clsx(shellClassName, "min-h-dvh")}
      onContextMenu={(event) => event.preventDefault()}
      style={devBackgroundStyle}
    >
      {isDraggingOver && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center rounded-2xl border-4 border-dashed border-cyan-400/70 bg-cyan-400/10 backdrop-blur-sm"
          style={
            isGameTheme
              ? {
                  borderColor: gameAccentStrong,
                  backgroundColor: gameAccentFaint,
                }
              : undefined
          }
        >
          <div
            className="rounded-2xl border border-cyan-300/30 bg-slate-950/80 px-8 py-6 text-center shadow-2xl"
            style={isGameTheme ? { borderColor: gameAccentMedium } : undefined}
          >
            <div className="text-4xl">📂</div>
            <p className="mt-3 text-lg font-semibold text-cyan-300" style={isGameTheme ? { color: gameAccent } : undefined}>
              {itemMods ? `Drop to import into ${itemMods.item_id}` : "Drop on a character card to import"}
            </p>
            <p className="mt-1 text-xs text-slate-400">Drop mod folders here</p>
          </div>
        </div>
      )}
      <div className={clsx("flex min-h-dvh w-full flex-col px-4 py-4 lg:px-6", isExperimentalBuild && "experimental-shell", `experimental-layout-${experimentalLayout}`)}>
        <section className={clsx("experimental-navigation sticky top-4 z-20 mt-0 flex flex-wrap items-center justify-between gap-3 rounded-[24px] p-4 backdrop-blur-md", panelClassName)} aria-label={isExperimentalBuild ? "Experimental app navigation" : undefined}>
            {isExperimentalBuild && isExperimentalLauncherLayout ? (
              <span className="order-first rounded-full border border-amber-300/35 bg-amber-300/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-200">
                Experimental
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setActiveTab("manager");
              }}
              className={clsx(
                "order-1 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                activeTab === "manager"
                  ? navActiveClassName
                  : navIdleClassName,
              )}
              style={activeTab === "manager" ? navActiveStyle : navIdleStyle}
            >
              <Layers3 className="h-4 w-4" />
              Manager
            </button>
            <label
              className={clsx(
                "inline-flex items-center gap-2 rounded-full border border-white/10 px-2.5 py-1.5 text-[10px] uppercase tracking-[0.12em] text-slate-300",
                gameSelectorPosition === "left" ? "order-0" : "order-last",
              )}
              style={isGameTheme ? { borderColor: gameAccentFaint, color: "#dbeafe" } : undefined}
            >
              Game
              <select
                value={highlightedGame}
                onChange={(event) => {
                  void handleGameSelect(event.currentTarget.value as GameKey);
                }}
                aria-label="Select active game"
                className={clsx(
                  "rounded-full border px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.08em]",
                  themeMode === "light"
                    ? "border-slate-300 bg-white text-slate-900"
                    : "border-white/15 bg-slate-950/65 text-slate-100",
                )}
                style={
                  isGameTheme
                    ? {
                        borderColor: gameAccentMedium,
                        backgroundColor: gameAccentSoft,
                        color: "#eaf6ff",
                      }
                    : undefined
                }
              >
                {GAME_ORDER.map((gameId) => (
                  <option key={gameId} value={gameId} style={{ backgroundColor: "#f8fafc", color: "#0f172a" }}>
                    {GAMES[gameId].shortLabel}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => {
                setActiveTab("browse");
              }}
              className={clsx(
                "order-3 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                activeTab === "browse"
                  ? navActiveClassName
                  : navIdleClassName,
              )}
              style={activeTab === "browse" ? navActiveStyle : navIdleStyle}
            >
              <Globe className="h-4 w-4" />
              {L.modBrowser}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("downloads");
              }}
              className={clsx(
                "order-2 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                activeTab === "downloads"
                  ? navActiveClassName
                  : navIdleClassName,
              )}
              style={activeTab === "downloads" ? navActiveStyle : navIdleStyle}
            >
              <HardDriveDownload className="h-4 w-4" />
              {L.downloads}
            </button>
            {showModdingSidesTab ? (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("modding-sites");
                }}
                className={clsx(
                  "order-4 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                  activeTab === "modding-sites"
                    ? navActiveClassName
                    : navIdleClassName,
                )}
                style={activeTab === "modding-sites" ? navActiveStyle : navIdleStyle}
              >
                <Globe className="h-4 w-4" />
                {L.moddingSides}
              </button>
            ) : null}
            {showDiscordTab ? (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("discord");
                }}
                className={clsx(
                  "order-8 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                  activeTab === "discord"
                    ? navActiveClassName
                    : navIdleClassName,
                )}
                style={activeTab === "discord" ? navActiveStyle : navIdleStyle}
              >
                <MessageCircle className="h-4 w-4" />
                {L.discord}
              </button>
            ) : null}
            {showNextcloudTabs ? (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("nextcloud-side");
                }}
                className={clsx(
                  "order-5 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                  activeTab === "nextcloud-side"
                    ? navActiveClassName
                    : navIdleClassName,
                )}
                style={activeTab === "nextcloud-side" ? navActiveStyle : navIdleStyle}
              >
                <Link2 className="h-4 w-4" />
                {L.cloudSide}
              </button>
            ) : null}
            {showModelViewerTab ? (
              <button
                type="button"
                onClick={() => setActiveTab("model-viewer")}
                className={clsx(
                  "order-7 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                  activeTab === "model-viewer" ? navActiveClassName : navIdleClassName,
                )}
                style={activeTab === "model-viewer" ? navActiveStyle : navIdleStyle}
              >
                <Layers3 className="h-4 w-4" />
                {L.modelViewer}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setActiveTab("fixes");
              }}
              className={clsx(
                "order-6 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                activeTab === "fixes"
                  ? navActiveClassName
                  : navIdleClassName,
              )}
              style={activeTab === "fixes" ? navActiveStyle : navIdleStyle}
            >
              <Gamepad2 className="h-4 w-4" />
              {L.fixManager}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("settings");
              }}
              className={clsx(
                "order-9 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition",
                activeTab === "settings"
                  ? navActiveClassName
                  : navIdleClassName,
              )}
              style={activeTab === "settings" ? navActiveStyle : navIdleStyle}
            >
              <Settings2 className="h-4 w-4" />
              {L.settings}
            </button>
            <button
              type="button"
              onClick={() => {
                void refresh();
              }}
              className={clsx(
                "order-last inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition disabled:cursor-wait disabled:opacity-70",
                isGameTheme
                  ? "text-slate-100 hover:brightness-110"
                  : "border-white/10 bg-white text-slate-950 hover:bg-cyan-100",
              )}
              style={
                isGameTheme
                  ? {
                      borderColor: gameAccentMedium,
                      backgroundColor: gameAccentSoft,
                    }
                  : undefined
              }
              disabled={loading || scanLoading || itemLoading || savingSettings}
            >
              <RefreshCw
                className={clsx(
                  "h-4 w-4",
                  (loading || scanLoading || itemLoading || savingSettings) && "animate-spin",
                )}
              />
              {L.refreshState}
            </button>
            <button
              type="button"
              onClick={() => void handleCheckForUpdates({ force: true })}
              disabled={updateChecking || updateDownloading}
              className={clsx(
                "order-last inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition disabled:cursor-wait disabled:opacity-70",
                updateInfo?.available
                  ? isGameTheme
                    ? "text-slate-100"
                    : "border-emerald-300/30 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25"
                  : isGameTheme
                    ? "text-slate-200/90 hover:bg-white/8"
                    : "border-white/10 text-slate-300 hover:bg-white/8",
              )}
              style={
                isGameTheme
                  ? {
                      borderColor: updateInfo?.available ? gameAccentStrong : gameAccentFaint,
                      backgroundColor: updateInfo?.available ? gameAccentSoft : "transparent",
                    }
                  : undefined
              }
            >
              <Download className="h-4 w-4" />
              {updateChecking
                ? "Checking…"
                : updateInfo?.available
                  ? `${updateInfo.app_update_available ? "App" : "Resources"} update available`
                  : "Check updates"}
            </button>
        </section>

        {activeTab === "settings" ? (
        <>
        <header className={clsx("mt-6 grid gap-6 rounded-[32px] p-7 lg:grid-cols-[1.6fr_1fr]", shellPanelClassName)}>
          <div>
            <div
              className="inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1 text-xs uppercase tracking-[0.3em] text-cyan-100"
              style={gameAccentPillStyle}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Manager Shell
            </div>
            <h1 className="mt-5 max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-5xl">
              Legacy data, live folders, real toggles.
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300/82 sm:text-lg">
              The app reads your resources catalog, merges added characters, sorts favorites, scans item
              folders, toggles mod state with the same DISABLED_ rename behavior, and keeps settings in the same
              compatible JSON workflow used by your existing setup.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            <section className={clsx("rounded-[24px] p-4", panelClassName)}>
              <div className={clsx("flex items-center gap-2 text-xs uppercase tracking-[0.26em]", textMutedClassName)}>
                <Settings2 className="h-4 w-4" />
                Settings Source
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-200">
                {state?.settings_found
                  ? "Loaded from your existing resources/settings.json"
                  : "Using compatible defaults until your resources folder is detected."}
              </p>
            </section>
            <section className={clsx("rounded-[24px] p-4", panelClassName)}>
              <div className={clsx("flex items-center gap-2 text-xs uppercase tracking-[0.26em]", textMutedClassName)}>
                <HardDriveDownload className="h-4 w-4" />
                Detected Install
              </div>
              <p className="mt-3 break-all text-sm leading-6 text-slate-200">
                {state?.legacy_install?.base_dir ?? "No install path detected yet"}
              </p>
            </section>
          </div>
        </header>

        <section className="mt-6 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className={clsx("rounded-[24px] p-5", panelClassName)}>
              <p className={clsx("text-xs uppercase tracking-[0.24em]", textMutedClassName)}>Games</p>
              <p className="mt-3 text-3xl font-semibold text-white">{GAME_ORDER.length}</p>
            </div>
            <div className={clsx("rounded-[24px] p-5", panelClassName)}>
              <p className={clsx("text-xs uppercase tracking-[0.24em]", textMutedClassName)}>Configured Paths</p>
              <p className="mt-3 text-3xl font-semibold text-white">{configuredCount}</p>
            </div>
            <div className={clsx("rounded-[24px] p-5", panelClassName)}>
              <p className={clsx("text-xs uppercase tracking-[0.24em]", textMutedClassName)}>App Version</p>
              <p className="mt-3 text-3xl font-semibold text-white">{state?.app_version ?? "—"}</p>
            </div>
          </div>

          <div className={clsx("rounded-[24px] p-5", panelClassName)}>
            <div className={clsx("flex items-center gap-2 text-xs uppercase tracking-[0.26em]", textMutedClassName)}>
              <Settings2 className="h-4 w-4" />
              Theme Settings
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {(["dark", "light", "game"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    void handleThemeChange(mode);
                  }}
                  disabled={themeSaving}
                  className={clsx(
                    "rounded-full border px-4 py-2 text-sm font-medium transition capitalize disabled:cursor-wait disabled:opacity-70",
                    themeMode === mode
                      ? "border-cyan-300/40 bg-cyan-500/20 text-cyan-100"
                      : "border-white/10 text-slate-300 hover:bg-white/8",
                  )}
                  style={themeMode === mode && isGameTheme ? gameAccentPillStyle : undefined}
                >
                  {themeSaving && themeMode === mode ? "Saving…" : mode}
                </button>
              ))}
            </div>
          </div>
        </section>
        </>
        ) : null}

        {error ? (
          <section role={isExperimentalBuild ? "alert" : undefined} aria-live={isExperimentalBuild ? "assertive" : undefined} className="mt-6 flex items-start gap-3 rounded-[24px] border border-rose-300/20 bg-rose-400/10 p-5 text-rose-100">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <h2 className="text-base font-semibold">Bootstrap failed</h2>
              <p className="mt-2 text-sm leading-6 text-rose-100/90">{error}</p>
            </div>
          </section>
        ) : null}

        {/* Update available banner */}
        {updateInfo?.available ? (
          <section
            className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-[24px] border border-emerald-300/20 bg-emerald-400/10 p-5 text-emerald-100"
            style={
              isGameTheme
                ? {
                    borderColor: gameAccentMedium,
                    backgroundColor: gameAccentFaint,
                    color: "#eaf6ff",
                  }
                : undefined
            }
          >
            <div className="flex items-start gap-3">
              <Download className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <h2 className="text-base font-semibold">Updates available</h2>
                <p className="mt-1 text-sm text-emerald-100/80" style={isGameTheme ? { color: "rgba(234, 246, 255, 0.82)" } : undefined}>
                  App: v{updateInfo.app_current_version ?? updateInfo.current_version} → v{updateInfo.app_latest_tag ?? updateInfo.latest_tag} {updateInfo.app_update_available ? "(update available)" : "(up to date)"}
                </p>
                <p className="mt-1 text-sm text-emerald-100/80" style={isGameTheme ? { color: "rgba(234, 246, 255, 0.82)" } : undefined}>
                  Resources: v{updateInfo.resources_current_version ?? "unknown"} → v{updateInfo.resources_latest_tag ?? "unknown"} {updateInfo.resources_update_available ? "(update available)" : "(up to date)"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadUpdate()}
              disabled={updateDownloading || !updateInfo.resources_update_available}
              className={clsx(
                "shrink-0 inline-flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-medium transition disabled:cursor-wait disabled:opacity-70",
                isGameTheme
                  ? "text-slate-100 hover:brightness-110"
                  : "border-emerald-300/30 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30",
              )}
              style={
                isGameTheme
                  ? {
                      borderColor: gameAccentStrong,
                      backgroundColor: gameAccentSoft,
                    }
                  : undefined
              }
            >
              <Download className="h-4 w-4" />
              {updateDownloading ? "Downloading…" : "Update Resources"}
            </button>
            <button
              type="button"
              onClick={() => {
                const approve = window.confirm(
                  `Download and launch updater for v${updateInfo.app_latest_tag ?? updateInfo.latest_tag}? This updates the app executable.`,
                );
                if (approve) {
                  void handleLaunchAppUpdater();
                }
              }}
              disabled={updateDownloading || !updateInfo.app_update_available}
              className={clsx(
                "shrink-0 inline-flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-medium transition disabled:cursor-wait disabled:opacity-70",
                isGameTheme
                  ? "text-slate-100 hover:brightness-110"
                  : "border-cyan-300/30 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30",
              )}
              style={
                isGameTheme
                  ? {
                      borderColor: gameAccentStrong,
                      backgroundColor: gameAccentSoft,
                    }
                  : undefined
              }
            >
              <Download className="h-4 w-4" />
              {updateDownloading ? "Preparing…" : "Update App"}
            </button>
          </section>
        ) : null}
        {updateMsg ? (
          <p className="mt-3 text-sm text-slate-300">{updateMsg}</p>
        ) : null}
        {changelog ? (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4">
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="release-changelog-title"
              className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-slate-900 text-slate-100 shadow-2xl"
            >
              <header className="flex items-start justify-between gap-4 border-b border-white/10 px-6 py-4">
                <div>
                  <h2 id="release-changelog-title" className="text-lg font-semibold">
                    {changelog.title} v{changelog.tag}
                  </h2>
                  <p className="mt-1 text-sm text-slate-400">Release notes from GitHub</p>
                </div>
                <button
                  type="button"
                  onClick={() => setChangelog(null)}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-slate-200 hover:bg-white/10"
                >
                  Close
                </button>
              </header>
              <div className="overflow-y-auto px-6 py-5">
                {changelog.notes.trim() ? (
                  <div className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-200">
                    {changelog.notes}
                  </div>
                ) : (
                  <p className="text-sm text-slate-400">This release does not include published release notes.</p>
                )}
              </div>
            </section>
          </div>
        ) : null}

        {activeTab === "browse" ? (
          <BrowseTab
            game={highlightedGame}
            gameModRoot={currentModRoot}
            onDownloadEvent={handleDownloadEvent}
            onGameSelect={(gameId) => {
              void handleGameSelect(gameId);
            }}
          />
        ) : activeTab === "modding-sites" && showModdingSidesTab ? (
          <section className="mt-4 space-y-4">
            <div className={clsx("sticky top-24 z-20 rounded-[24px] p-4 backdrop-blur-md", panelClassName)}>
              <div className={clsx("grid gap-3", showNextcloudTabs ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModdingSiteTab("gbweb");
                  }}
                  className={clsx(
                    "rounded-2xl border px-4 py-4 text-sm font-semibold transition",
                    activeModdingSiteTab === "gbweb"
                      ? "border-cyan-300/45 bg-cyan-500/20 text-cyan-100"
                      : "border-white/10 bg-white/4 text-slate-200 hover:bg-white/8",
                  )}
                >
                  GameBanana
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModdingSiteTab("arca");
                  }}
                  className={clsx(
                    "rounded-2xl border px-4 py-4 text-sm font-semibold transition",
                    activeModdingSiteTab === "arca"
                      ? "border-cyan-300/45 bg-cyan-500/20 text-cyan-100"
                      : "border-white/10 bg-white/4 text-slate-200 hover:bg-white/8",
                  )}
                >
                  Arca
                </button>
                {showNextcloudTabs ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveModdingSiteTab("nextcloud");
                    }}
                    className={clsx(
                      "rounded-2xl border px-4 py-4 text-sm font-semibold transition",
                      activeModdingSiteTab === "nextcloud"
                        ? "border-cyan-300/45 bg-cyan-500/20 text-cyan-100"
                        : "border-white/10 bg-white/4 text-slate-200 hover:bg-white/8",
                    )}
                  >
                      Cloud Public Share
                  </button>
                ) : null}
              </div>
            </div>

            {activeModdingSiteTab === "gbweb" ? (
              <GameBananaWebTab
                game={highlightedGame}
                gameModRoot={currentModRoot}
                rememberWebSessions={rememberWebSessions}
                enableLoginHelperHints={enableLoginHelperHints}
                enableAdBlocker={enableWebAdblocker}
                savedUsername={gameBananaSavedUsername}
                savedPassword={gameBananaSavedPassword}
                onDownloadEvent={handleDownloadEvent}
                onGameSelect={(gameId) => {
                  void handleGameSelect(gameId);
                }}
              />
            ) : activeModdingSiteTab === "arca" ? (
              <ArcaTab
                gameModRoot={currentModRoot}
                rememberWebSessions={rememberWebSessions}
                enableLoginHelperHints={enableLoginHelperHints}
                enableAdBlocker={enableWebAdblocker}
                savedUsername={arcaSavedUsername}
                savedPassword={arcaSavedPassword}
                onDownloadEvent={handleDownloadEvent}
              />
            ) : showNextcloudTabs ? (
              <NextcloudTab
                game={highlightedGame}
                gameModRoot={currentModRoot}
                rememberWebSessions={rememberWebSessions}
                onDownloadEvent={handleDownloadEvent}
                links={draftSettings?.nextcloud_links ?? persistedSettings?.nextcloud_links ?? {
                  gi: "",
                  hsr: "",
                  wuwa: "",
                  zzz: "",
                  end: "",
                  sp: "",
                }}
                onGameSelect={(gameId) => {
                  void handleGameSelect(gameId);
                }}
              />
            ) : null}
          </section>
        ) : activeTab === "nextcloud-side" && showNextcloudTabs ? (
          <NextcloudTab
            game={highlightedGame}
            gameModRoot={currentModRoot}
            rememberWebSessions={rememberWebSessions}
            onDownloadEvent={handleDownloadEvent}
            links={(() => {
              const sideLink = draftSettings?.nextcloud_side_link
                ?? persistedSettings?.nextcloud_side_link
                ?? "";
              return {
                gi: sideLink,
                hsr: sideLink,
                wuwa: sideLink,
                zzz: sideLink,
                end: sideLink,
                sp: sideLink,
              };
            })()}
            onGameSelect={(gameId) => {
              void handleGameSelect(gameId);
            }}
          />
        ) : activeTab === "discord" && showDiscordTab ? (
          <DiscordTab
            rememberWebSessions={rememberWebSessions}
            gameModRoot={currentModRoot}
            onDownloadEvent={handleDownloadEvent}
          />
        ) : activeTab === "model-viewer" && showModelViewerTab ? (
          <ModelViewerTab gameModPath={currentModRoot} language={language} />
        ) : (
          <>

        {activeTab === "manager" ? (
        <>
        {isExperimentalLauncherLayout ? (
          <section className={clsx("mt-4 grid gap-4 rounded-[28px] p-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(250px,0.7fr)]", panelClassName)} aria-label="Selected game workspace">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><span className="rounded-full border border-cyan-300/25 bg-cyan-300/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-100">Active game</span><span className="text-xs text-slate-400">{currentModRoot ? "Mod folder configured" : "Mod folder not configured"}</span></div>
              <h1 className="mt-2 truncate text-2xl font-semibold text-white">{highlightedGameConfig.name}</h1>
              <p className="mt-1 truncate font-mono text-xs text-slate-400" title={currentModRoot || undefined}>{currentModRoot || "Set this game's mod folder in Settings to get started."}</p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs"><span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-slate-200">{currentCategory?.items.length ?? 0} {activeCategory}</span><span className="rounded-full border border-emerald-300/20 bg-emerald-300/10 px-3 py-1.5 text-emerald-100">{currentCategory?.items.reduce((count, item) => count + item.enabled_mods, 0) ?? 0} enabled</span><span className="rounded-full border border-rose-300/20 bg-rose-300/10 px-3 py-1.5 text-rose-100">{currentCategory?.items.reduce((count, item) => count + item.disabled_mods, 0) ?? 0} disabled</span><span role={isExperimentalBuild ? "status" : undefined} aria-live={isExperimentalBuild ? "polite" : undefined} className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-slate-300">{managerStatusMessage}</span></div>
            </div>
            <div className="flex flex-col justify-center gap-2 rounded-2xl border border-white/8 bg-black/10 p-4"><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">Mod workflow</p><div className="grid grid-cols-3 gap-2"><button type="button" onClick={() => setActiveTab("browse")} className="rounded-xl border border-cyan-300/20 bg-cyan-300/8 px-3 py-2 text-xs font-medium text-cyan-100 transition hover:bg-cyan-300/15">Browse mods</button><button type="button" onClick={() => setActiveTab("downloads")} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10">Downloads</button><button type="button" onClick={() => setActiveTab("fixes")} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10">Fix tools</button></div></div>
          </section>
        ) : null}
        {isMainAppLayout && (activeCategory !== "characters" || managerCharacterView !== "workspace") ? (
          <section className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            {GAME_ORDER.map(renderGameCard)}
          </section>
        ) : null}

        <section
          className={clsx(
            "mt-4 grid gap-4",
            isExperimentalLauncherLayout
              ? isBrowsingExperimentalCharacterGrid
                ? "xl:grid-cols-[200px_minmax(0,1fr)]"
                : "xl:grid-cols-[200px_minmax(260px,0.9fr)_minmax(320px,1.1fr)]"
              : activeCategory === "characters"
                ? "xl:grid-cols-[240px_minmax(0,1fr)]"
                : "xl:grid-cols-[240px_340px_minmax(0,1fr)]",
          )}
        >
          <aside className={clsx("rounded-[28px] p-6 xl:sticky xl:top-24 xl:max-h-[calc(100vh-7rem)] xl:overflow-y-auto", panelClassName)}>
            <div className={clsx("flex items-center gap-2 text-xs uppercase tracking-[0.28em]", textMutedClassName)}>
              <Layers3 className="h-4 w-4" />
              Categories
            </div>
            <div className="mt-5 space-y-3 pr-1">
              {CATEGORY_ORDER.map((category) => {
                const summary = inventory?.categories.find((entry) => entry.category === category);
                const isActive = activeCategory === category;

                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => {
                      void handleCategorySelect(category);
                    }}
                    className={clsx(
                      "w-full rounded-2xl border border-white/8 bg-white/4 p-4 text-left transition hover:bg-white/8",
                      isActive && "border-white/25 bg-white/10",
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium capitalize text-white">{category}</p>
                        <p className="mt-1 text-xs text-slate-400">{summary?.items.length ?? 0} items</p>
                      </div>
                      <div className="text-right text-xs text-slate-300">
                        <p>{summary?.items.reduce((count, item) => count + item.enabled_mods, 0) ?? 0} enabled</p>
                        <p>{summary?.items.reduce((count, item) => count + item.disabled_mods, 0) ?? 0} disabled</p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            {showPresets ? (
            <section className="mt-5 rounded-2xl border border-violet-300/20 bg-violet-400/8 p-3">
              <h3 className="text-sm font-semibold text-violet-100">{highlightedGameConfig.shortLabel} presets</h3>
              <p className="mt-1 text-[11px] leading-4 text-slate-400">
                Saves enabled states for every mod in this game.
              </p>
              <input
                value={gamePresetName}
                onChange={(event) => setGamePresetName(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleSaveGamePreset();
                }}
                placeholder="Preset name"
                aria-label="Game preset name"
                className="mt-3 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => void handleSaveGamePreset()}
                disabled={gamePresetBusy || !gamePresetName.trim() || !currentModRoot}
                className="mt-2 w-full rounded-xl border border-violet-300/25 bg-violet-400/15 px-3 py-2 text-xs font-medium text-violet-100 transition hover:bg-violet-400/25 disabled:opacity-50"
              >
                {gamePresetBusy ? "Working…" : "Save current"}
              </button>
              <select
                value={selectedGamePresetId}
                onChange={(event) => setSelectedGamePresetId(event.currentTarget.value)}
                aria-label="Choose a game mod preset"
                className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/60 px-2 py-2 text-xs text-white"
              >
                <option value="">Select a preset…</option>
                {gamePresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name} ({preset.mods.length})
                  </option>
                ))}
              </select>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleApplyGamePreset()}
                  disabled={gamePresetBusy || !selectedGamePresetId || !currentModRoot}
                  className="rounded-xl border border-emerald-300/25 bg-emerald-400/15 px-2 py-2 text-xs text-emerald-100 transition hover:bg-emerald-400/25 disabled:opacity-50"
                >
                  Load
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteGamePreset()}
                  disabled={gamePresetBusy || !selectedGamePresetId}
                  className="rounded-xl border border-rose-300/20 px-2 py-2 text-xs text-rose-100 transition hover:bg-rose-400/10 disabled:opacity-50"
                >
                  Delete
                </button>
              </div>
              {gamePresetFeedback ? (
                <p className="mt-2 break-words text-[11px] text-slate-300">{gamePresetFeedback}</p>
              ) : null}
            </section>
            ) : null}
          </aside>

          {isMainAppLayout && activeCategory === "characters" && managerCharacterView === "workspace" ? null : (
          <aside className={clsx("rounded-[28px] p-6", panelClassName)}>
            <div className={clsx(
              "sticky top-24 z-20 rounded-2xl pb-3 pt-2",
              themeMode === "light" ? "bg-slate-50" : themeMode === "game" ? "bg-transparent" : "bg-slate-950",
            )}>
              <div className={managerControlCardClassName}>
                <div className={clsx("flex items-center gap-2 text-xs uppercase tracking-[0.28em]", textMutedClassName)}>
                  <Gamepad2 className="h-4 w-4" />
                  {highlightedGameConfig.name} Items
                </div>
                <p className="mt-3 break-all text-sm leading-6 text-slate-300/82">{currentCategory?.folder_path ?? currentModRoot}</p>
                <input
                  value={itemSearch}
                  onChange={(e) => {
                    setItemSearch(e.currentTarget.value);
                  }}
                  placeholder="Search…"
                  className={clsx("mt-3", managerControlInputClassName)}
                />
              </div>

              {activeCategory === "characters" ? (
                <div className={clsx("mt-3", managerControlCardClassName)}>
                  {addCharFormOpen ? (
                    <div className="space-y-3">
                      <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Add Custom Character</p>
                      <input
                        value={addCharId}
                        onChange={(e) => { setAddCharId(e.currentTarget.value); }}
                        placeholder="ID (e.g. MyChar)"
                        className={managerControlInputMonoClassName}
                      />
                      <input
                        value={addCharName}
                        onChange={(e) => { setAddCharName(e.currentTarget.value); }}
                        placeholder="Display name"
                        className={themeMode === "light"
                          ? "w-full rounded-xl border border-slate-300/75 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500"
                          : "w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => { void handleAddCharacter(); }}
                          disabled={addingChar || !addCharId.trim() || !addCharName.trim()}
                          className="flex-1 rounded-full border border-white/10 bg-white py-2 text-sm font-medium text-slate-950 transition hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-70"
                        >
                          {addingChar ? "Adding..." : "Add"}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setAddCharFormOpen(false); setAddCharId(""); setAddCharName(""); }}
                          className="flex-1 rounded-full border border-white/10 py-2 text-sm text-slate-300 transition hover:bg-white/8"
                        >
                          Cancel
                        </button>
                      </div>
                      {scanError ? <p className="text-xs text-rose-300">{scanError}</p> : null}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => { setAddCharFormOpen(true); }}
                      className="w-full rounded-xl border border-dashed border-white/15 py-2 text-sm text-slate-400 transition hover:border-white/30 hover:text-white"
                    >
                      + Add Custom Character
                    </button>
                  )}
                </div>
              ) : null}
            </div>

            <div
              className={clsx(
                "mt-2 min-w-0 overflow-x-hidden pr-1",
                activeCategory === "characters"
                  ? effectiveCharacterLayout === "compact-list"
                    ? "manager-character-list"
                    : effectiveCharacterLayout === "original-grid"
                      ? "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6"
                      : clsx("manager-character-grid", `manager-character-grid-${effectiveCharacterLayout}`)
                  : "max-h-[58vh] space-y-3 overflow-y-auto",
              )}
            >
              {filteredItems.length ? (
                filteredItems.map((item) => {
                  const isActive = activeItemId === item.id;

                  return (
                    <article
                      key={item.id}
                      data-drop-item-id={item.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (activeCategory === "characters") {
                          setManagerCharacterView("workspace");
                        }
                        void loadItemMods(highlightedGame, activeCategory, item, currentModRoot);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") {
                          return;
                        }
                        event.preventDefault();
                        if (activeCategory === "characters") {
                          setManagerCharacterView("workspace");
                        }
                        void loadItemMods(highlightedGame, activeCategory, item, currentModRoot);
                      }}
                      className={clsx(
                        "w-full rounded-2xl border border-white/8 bg-white/4 p-4 text-left transition hover:bg-white/8",
                        activeCategory === "characters" && effectiveCharacterLayout === "original-grid" && "min-h-[138px] p-2.5",
                        activeCategory === "characters" && effectiveCharacterLayout === "portrait-grid" && "min-h-[205px] p-3",
                        activeCategory === "characters" && effectiveCharacterLayout === "compact-grid" && "min-h-[118px] p-2",
                        activeCategory === "characters" && effectiveCharacterLayout === "compact-list" && "flex min-h-[72px] items-center p-3",
                        isActive && "border-white/25 bg-white/10",
                      )}
                    >
                      <div className={clsx(
                        "flex",
                        activeCategory === "characters" && effectiveCharacterLayout === "compact-list"
                          ? "items-center justify-between gap-3"
                          : activeCategory === "characters"
                            ? "h-full flex-col"
                            : "items-start justify-between gap-3",
                      )}>
                        <div className={clsx(activeCategory === "characters" && effectiveCharacterLayout === "compact-list" ? "flex items-center gap-3" : activeCategory === "characters" ? "flex h-full flex-col" : "flex min-w-0 items-start gap-3") }>
                          <div
                            className={clsx(
                              "relative shrink-0 overflow-hidden rounded-xl border bg-slate-900/60",
                              categoryIconAccent(activeCategory),
                              activeCategory !== "characters"
                                ? "h-16 w-16"
                                : effectiveCharacterLayout === "portrait-grid"
                                  ? "mx-auto h-20 w-20"
                                  : effectiveCharacterLayout === "compact-grid"
                                    ? "mx-auto h-10 w-10"
                                    : effectiveCharacterLayout === "compact-list"
                                    ? "h-10 w-10"
                                    : "mx-auto h-12 w-12",
                            )}
                          >
                            <div className="absolute inset-0 flex h-full w-full items-center justify-center text-xs font-semibold uppercase text-slate-300">
                              {iconFallbackLabel(activeCategory, item.name, item.id)}
                            </div>
                            {item.icon_path ? (
                              <img
                                src={iconDataUrls[item.icon_path] ?? toAssetSrc(item.icon_path)}
                                alt={item.name}
                                className="relative z-10 h-full w-full object-cover"
                                onError={(e) => {
                                  if (!item.icon_path || iconDataUrls[item.icon_path]) {
                                    (e.currentTarget as HTMLImageElement).style.display = "none";
                                    return;
                                  }

                                  void invoke<string>("load_image_data_url", { path: item.icon_path })
                                    .then((dataUrl) => {
                                      setIconDataUrls((current) => ({ ...current, [item.icon_path!]: dataUrl }));
                                    })
                                    .catch(() => {
                                      (e.currentTarget as HTMLImageElement).style.display = "none";
                                    });
                                }}
                              />
                            ) : null}
                          </div>

                          {activeCategory === "characters" ? (
                            <>
                              <p                               className={clsx("mt-1.5 text-[12px] font-semibold leading-4 text-white", effectiveCharacterLayout === "compact-list" ? "text-left" : "text-center", "manager-character-name")}>{item.name}</p>
                              <p                               className={clsx("mt-1 font-mono text-[10px] text-slate-400", effectiveCharacterLayout === "compact-list" ? "text-left" : "text-center", "manager-character-id")}>{item.id}</p>
                              <div                               className={clsx("pt-1.5 text-[10px] text-slate-300", effectiveCharacterLayout === "compact-list" ? "" : "mt-auto", "manager-character-stats")}>
                                <div className="flex items-center justify-between">
                                  <span>{item.total_mods} mods</span>
                                  <span>{item.enabled_mods} enabled</span>
                                </div>
                              </div>
                            </>
                          ) : (
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="truncate text-sm font-medium text-white">{item.name}</p>
                                {item.is_custom ? (
                                  <span className="shrink-0 rounded-full border border-violet-300/20 bg-violet-300/10 px-2 py-0.5 text-[9px] uppercase tracking-[0.2em] text-violet-200">
                                    Custom
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-1 font-mono text-xs text-slate-400">{item.id}</p>
                            </div>
                          )}
                        </div>

                        <div className={clsx("flex shrink-0 items-center gap-1", activeCategory === "characters" && isCharacterGridLayout ? "mt-2 justify-center" : "") }>
                          {item.is_custom ? (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                void handleRemoveCharacter(item.id);
                              }}
                              disabled={removingCharId === item.id}
                              className="inline-flex items-center rounded-full border border-rose-300/20 bg-rose-300/10 px-2 py-1 text-[10px] text-rose-100 disabled:cursor-wait disabled:opacity-70"
                              title="Remove custom character"
                            >
                              {removingCharId === item.id ? "…" : "×"}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              void handleToggleFavorite(item.id);
                            }}
                            disabled={favoriteItemId === item.id}
                            className={clsx(
                              "inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] disabled:cursor-wait disabled:opacity-70",
                              item.favorite
                                ? "border-amber-300/20 bg-amber-300/10 text-amber-100"
                                : "border-white/10 bg-slate-950/35 text-slate-300",
                            )}
                          >
                            <Star className={clsx("h-3 w-3", item.favorite && "fill-current")} />
                            {favoriteItemId === item.id ? "Saving" : item.favorite ? "Fav" : "Star"}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })
              ) : (
                <p className="rounded-2xl border border-white/8 bg-white/4 p-4 text-sm text-slate-400">
                  {itemSearch.trim() ? "No items match your search." : "No item metadata loaded for this category yet."}
                </p>
              )}
            </div>

          </aside>
          )}

          {(isMainAppLayout && activeCategory === "characters" && managerCharacterView === "grid") || isBrowsingExperimentalCharacterGrid ? null : !itemMods && activeCategory === "characters" ? (
            <section className={clsx(
              "rounded-[28px] p-6",
              activeCategory === "characters" && managerCharacterView === "workspace" ? "p-4" : "",
              panelClassName,
            )}>
              <div className="flex h-full min-h-[320px] items-center justify-center rounded-2xl border border-dashed border-white/20 bg-white/4 px-6 text-center text-slate-300">
                {effectiveCharacterLayout === "compact-list" ? "Select an item from the center list to view its mods and details here." : "Select a character from the grid to open its mod list and preview workspace."}
              </div>
            </section>
          ) : (
          <section className={clsx(
            "rounded-[28px] p-6",
            activeCategory === "characters" ? "p-4" : "",
            panelClassName,
          )}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                {activeCategory !== "characters" ? (
                  <div className="flex items-center gap-2 text-xs uppercase tracking-[0.28em] text-slate-400">
                    <FolderTree className="h-4 w-4" />
                    Item Mods
                  </div>
                ) : null}
                {activeCategory === "characters" && isMainAppLayout ? (
                  <button
                    type="button"
                    onClick={() => {
                      setManagerCharacterView("grid");
                      setItemMods(null);
                      setModDetails(null);
                      setModPreviewImages([]);
                      setActiveItemId(null);
                    }}
                    className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-xs text-slate-200 transition hover:bg-white/8"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to character grid
                  </button>
                ) : null}
                <h2 className={clsx(
                  "font-semibold text-white",
                  activeCategory === "characters" ? "mt-1 text-xl" : "mt-3 text-2xl",
                )}>{itemMods?.item_name ?? "Select an item"}</h2>
                <div className="mt-1 flex items-center gap-3">
                  <p className="break-all font-mono text-xs text-slate-400">{itemMods?.path ?? currentModRoot}</p>
                  {itemMods?.path ? (
                    <button
                      type="button"
                      onClick={() => { void handleOpenInExplorer(itemMods.path); }}
                      className="shrink-0 rounded-full border border-emerald-300/30 bg-emerald-500/20 px-3 py-1 text-xs font-medium text-emerald-100 transition hover:bg-emerald-500/30"
                      title="Open folder in Explorer"
                    >
                      Open
                    </button>
                  ) : null}
                </div>
                <input
                  value={modSearch}
                  onChange={(event) => {
                    setModSearch(event.currentTarget.value);
                  }}
                  placeholder="Search mods..."
                  className={clsx("mt-2 max-w-[420px]", managerControlInputClassName)}
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="text-xs uppercase tracking-[0.16em] text-slate-400">{L.sort}</label>
                  <select
                    value={modSortOrder}
                    onChange={(event) => {
                      const nextMode = event.currentTarget.value as "name" | "time_added";
                      updateDraftSettings((current) => ({ ...current, mod_sort_order: nextMode }));
                    }}
                    className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-white"
                  >
                    <option value="name">{L.sortName}</option>
                    <option value="time_added">{L.sortTimeAdded}</option>
                  </select>
                </div>
              </div>
              <div className="grid min-w-[220px] grid-cols-3 gap-3">
                <div className="rounded-2xl border border-white/8 bg-white/4 p-2 text-center">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Total</p>
                  <p className="mt-1 text-xl font-semibold text-white">{itemMods?.total_mods ?? 0}</p>
                </div>
                <div className="rounded-2xl border border-white/8 bg-white/4 p-2 text-center">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Enabled</p>
                  <p className="mt-1 text-xl font-semibold text-white">{itemMods?.enabled_mods ?? 0}</p>
                </div>
                <div className="rounded-2xl border border-white/8 bg-white/4 p-2 text-center">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Disabled</p>
                  <p className="mt-1 text-xl font-semibold text-white">{itemMods?.disabled_mods ?? 0}</p>
                </div>
              </div>
            </div>

            {scanError ? (
              <div role={isExperimentalBuild ? "alert" : undefined} aria-live={isExperimentalBuild ? "assertive" : undefined} className="mt-4 rounded-2xl border border-rose-300/20 bg-rose-400/10 p-4 text-sm leading-6 text-rose-100">
                {scanError}
              </div>
            ) : null}

            {itemMods && itemMods.total_mods > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => { void handleBatchToggle(true); }}
                  disabled={batchToggling}
                  className="rounded-full border border-white/10 px-4 py-1.5 text-xs text-slate-200 transition hover:bg-white/8 disabled:cursor-wait disabled:opacity-60"
                >
                  {batchToggling ? "Working…" : "Enable All"}
                </button>
                <button
                  type="button"
                  onClick={() => { void handleBatchToggle(false); }}
                  disabled={batchToggling}
                  className="rounded-full border border-white/10 px-4 py-1.5 text-xs text-slate-200 transition hover:bg-white/8 disabled:cursor-wait disabled:opacity-60"
                >
                  {batchToggling ? "Working…" : "Disable All"}
                </button>
              </div>
            ) : null}

            {itemMods ? (
              <div className="mt-2 space-y-2">
                {dragDropMsg && (
                  <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300">
                    <span>{dragDropMsg}</span>
                    <button onClick={() => setDragDropMsg(null)} className="ml-2 text-slate-500 hover:text-white">✕</button>
                  </div>
                )}
                <p className="text-[10px] text-slate-500">Drag &amp; drop mod folders onto the window, or paste a path below.</p>
                <div className="flex items-center gap-2">
                <input
                  value={importSource}
                  onChange={(e) => { setImportSource(e.currentTarget.value); }}
                  placeholder="Paste a mod folder path to import…"
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 font-mono text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => { void handleImportMod(); }}
                  disabled={importingMod || !importSource.trim()}
                  className="shrink-0 rounded-full border border-white/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-70"
                >
                  {importingMod ? "Importing…" : "Import Folder"}
                </button>
              </div>
              </div>
            ) : null}

            <div className={clsx(
              "mt-3 grid gap-3 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] xl:items-start",
              activeCategory === "characters" ? "xl:h-[calc(100vh-23rem)]" : "xl:h-[72vh]",
            )}>
              <div className="space-y-3 pr-1 xl:h-full xl:min-h-0 xl:overflow-y-auto">
              {itemLoading ? (
                <div role={isExperimentalBuild ? "status" : undefined} aria-live={isExperimentalBuild ? "polite" : undefined} className="rounded-2xl border border-white/8 bg-white/4 p-5 text-sm text-slate-300">
                  Loading item mods...
                </div>
              ) : filteredSortedItemMods.length ? (
                filteredSortedItemMods.map((mod) => (
                  <article
                    key={mod.path}
                    className={clsx(
                      "cursor-pointer rounded-[20px] border bg-white/4 p-3 transition",
                      modDetails?.mod_path === modPreviewFolderPath(highlightedGame, mod.path)
                        ? "border-cyan-300/35 bg-cyan-300/10"
                        : "border-white/8 hover:border-white/25 hover:bg-white/8",
                    )}
                    onClick={() => {
                      void loadModDetails(mod.path);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      if (persistedSettings?.right_click_toggle_mods) {
                        void handleToggleMod(mod.path);
                      }
                    }}
                  >
                    <div className="flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          {renamingModPath === mod.path ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={renameModInput}
                                onChange={(event) => {
                                  setRenameModInput(event.currentTarget.value);
                                }}
                                onClick={(event) => {
                                  event.stopPropagation();
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    void handleRenameMod(mod.path);
                                  }
                                  if (event.key === "Escape") {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    setRenamingModPath(null);
                                    setRenameModInput("");
                                  }
                                }}
                                className="min-w-[220px] flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm text-white"
                                placeholder="Folder name"
                              />
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleRenameMod(mod.path);
                                }}
                                disabled={renameModBusy || !renameModInput.trim()}
                                className="rounded-xl border border-white/10 bg-white px-3 py-2 text-xs font-medium text-slate-950 transition hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-70"
                              >
                                {renameModBusy ? "Saving..." : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setRenamingModPath(null);
                                  setRenameModInput("");
                                }}
                                className="rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/8"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-2">
                                <p className="text-base font-medium text-white">{mod.display_name}</p>
                                {highlightedGame !== "sp" ? (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setRenamingModPath(mod.path);
                                      setRenameModInput(mod.display_name);
                                    }}
                                    className="rounded-lg border border-white/10 px-2 py-1 text-[10px] uppercase tracking-[0.18em] text-slate-200 transition hover:bg-white/8"
                                  >
                                    Rename
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleSyncPersistSwapkeys(mod.path);
                                  }}
                                  disabled={syncingPersistPath === mod.path || previewCopyingPath === mod.path}
                                  className="rounded-lg border border-cyan-300/28 bg-cyan-400/12 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-cyan-100 transition hover:bg-cyan-400/24 disabled:cursor-wait disabled:opacity-70"
                                  title="Sync global persist values from d3dx_user.ini for this mod"
                                >
                                  {syncingPersistPath === mod.path ? "Saving" : "Safe Mod Toggles"}
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleAddPreview(mod.path);
                                  }}
                                  disabled={previewCopyingPath === mod.path || syncingPersistPath === mod.path}
                                  className="rounded-lg border border-emerald-300/28 bg-emerald-400/12 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-emerald-100 transition hover:bg-emerald-400/24 disabled:cursor-wait disabled:opacity-70"
                                  title="Copy an image into this mod folder as the preview"
                                >
                                  {previewCopyingPath === mod.path ? "Copying" : "Add Preview"}
                                </button>
                              </div>
                              {persistSyncFeedback[mod.path] ? (
                                <p
                                  className={clsx(
                                    "mt-1 text-[10px]",
                                    persistSyncFeedback[mod.path].kind === "saved"
                                      ? "text-emerald-200"
                                      : persistSyncFeedback[mod.path].kind === "unchanged"
                                        ? "text-slate-300"
                                        : "text-rose-200",
                                  )}
                                >
                                  {persistSyncFeedback[mod.path].message}
                                </p>
                              ) : null}
                            </>
                          )}
                          <p className="mt-2 break-all font-mono text-xs text-slate-400">{mod.path}</p>
                          <p className="mt-1 text-[11px] text-slate-400">
                            {L.timeAdded}: {formatEpochLabel(mod.time_added_epoch ?? null, language)}
                          </p>
                        </div>
                        <span
                          className={clsx(
                            "rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em]",
                            mod.disabled
                              ? "border border-rose-300/20 bg-rose-300/10 text-rose-100"
                              : "border border-emerald-300/20 bg-emerald-300/10 text-emerald-100",
                          )}
                        >
                          {mod.disabled ? "Disabled" : "Enabled"}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleOpenInExplorer(mod.path);
                          }}
                          className="rounded-xl border border-white/10 px-4 py-2 text-sm text-slate-200 transition hover:bg-white/8"
                          title="Open in Explorer"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            void handleToggleMod(mod.path);
                          }}
                          disabled={togglePath === mod.path}
                          className="rounded-xl border border-white/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-70"
                        >
                          {togglePath === mod.path ? "Working..." : mod.disabled ? "Enable" : "Disable"}
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              ) : (
                <div className="rounded-[24px] border border-white/8 bg-white/4 p-6 text-sm leading-6 text-slate-300/82">
                  {modSearch.trim() ? "No mods match your search." : "No mod folders found for this item yet."}
                </div>
              )}
              </div>

              <div className="rounded-[24px] border border-white/8 bg-white/4 p-5 xl:flex xl:h-full xl:min-h-0 xl:flex-col">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-400">INI Inspector</p>
              <p className="mt-2 break-all font-mono text-xs text-slate-400">
                {modDetails?.ini_path ?? modDetails?.mod_path ?? "Select a mod and inspect it."}
              </p>

              {modPreviewImages.length > 0 ? (
                <div className="mt-4 rounded-2xl border border-amber-300/35 bg-white/95 p-2">
                  <div className="relative flex h-[220px] items-center justify-center overflow-hidden rounded-xl bg-[#e5e3e1]">
                    {!previewLoadError ? (
                      <img
                        src={previewDataUrl ?? toAssetSrc(currentPreviewPath ?? "")}
                        alt={`mod preview ${previewIndex + 1}`}
                        className="max-h-full w-auto max-w-full object-contain"
                        onError={() => {
                          if (!previewDataUrl && currentPreviewPath) {
                            void ensurePreviewFallback(currentPreviewPath);
                          } else {
                            setPreviewLoadError(true);
                          }
                        }}
                      />
                    ) : (
                      <div className="px-4 text-center text-sm text-slate-500">
                        Preview image failed to load. Path may contain special characters.
                      </div>
                    )}
                    {modPreviewImages.length > 1 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewIndex((current) =>
                              (current - 1 + modPreviewImages.length) % modPreviewImages.length,
                            );
                          }}
                          className="absolute left-2 rounded-lg border border-amber-300/60 bg-amber-500/90 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-500"
                        >
                          ◀
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewIndex((current) => (current + 1) % modPreviewImages.length);
                          }}
                          className="absolute right-2 rounded-lg border border-amber-300/60 bg-amber-500/90 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-500"
                        >
                          ▶
                        </button>
                      </>
                    ) : null}
                  </div>
                  {modPreviewImages.length > 1 ? (
                    <p className="mt-2 text-center text-xs text-slate-500">
                      Preview {previewIndex + 1} / {modPreviewImages.length}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div className="mt-4 rounded-2xl border border-white/15 bg-slate-900/35 p-4">
                  <div className="flex h-[150px] items-center justify-center rounded-xl border border-dashed border-white/20 text-sm text-slate-400">
                    No preview image found for this mod.
                  </div>
                </div>
              )}
              <div className="mt-4 space-y-2 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:pr-1">
                {modDetailsLoading ? (
                  <p role={isExperimentalBuild ? "status" : undefined} aria-live={isExperimentalBuild ? "polite" : undefined} className="text-sm text-slate-300">Loading INI data...</p>
                ) : modDetails?.mod_path ? (
                  <>
                    {showPresets ? (
                    <section className="mb-3 rounded-2xl border border-cyan-300/15 bg-cyan-400/5 p-3">
                      <p className="text-xs font-semibold text-cyan-100">Mod toggle presets</p>
                      <p className="mt-1 text-[11px] leading-5 text-slate-400">
                        Save and restore this mod’s persisted values from d3dx_user.ini.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <input
                          value={modTogglePresetName}
                          onChange={(event) => setModTogglePresetName(event.currentTarget.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void handleSaveModTogglePreset();
                          }}
                          placeholder="Preset name"
                          aria-label="Mod toggle preset name"
                          className="min-w-[140px] flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveModTogglePreset()}
                          disabled={modTogglePresetBusy || !modTogglePresetName.trim()}
                          className="rounded-full border border-cyan-300/25 bg-cyan-400/15 px-3 py-2 text-xs text-cyan-100 transition hover:bg-cyan-400/25 disabled:opacity-50"
                        >
                          {modTogglePresetBusy ? "Working…" : "Save values"}
                        </button>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <select
                          value={selectedModTogglePresetId}
                          onChange={(event) => setSelectedModTogglePresetId(event.currentTarget.value)}
                          aria-label="Choose a mod toggle preset"
                          className="min-w-[140px] flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-white"
                        >
                          <option value="">Select a preset…</option>
                          {modTogglePresets.map((preset) => (
                            <option key={preset.id} value={preset.id}>{preset.name}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleApplyModTogglePreset()}
                          disabled={modTogglePresetBusy || !selectedModTogglePresetId}
                          className="rounded-full border border-emerald-300/25 bg-emerald-400/15 px-3 py-2 text-xs text-emerald-100 transition hover:bg-emerald-400/25 disabled:opacity-50"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteModTogglePreset()}
                          disabled={modTogglePresetBusy || !selectedModTogglePresetId}
                          className="rounded-full border border-rose-300/20 px-3 py-2 text-xs text-rose-100 transition hover:bg-rose-400/10 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </div>
                      {modTogglePresetFeedback ? (
                        <p className="mt-2 text-[11px] text-slate-300">{modTogglePresetFeedback}</p>
                      ) : null}
                    </section>
                    ) : null}

                    {modDetails.toggles.length ? modDetails.toggles.map((toggle) => {
                      const toggleIdentity = `${toggle.ini_path}|${toggle.name}`;
                      const toggleFileLabel = toggle.ini_path.split(/[\\/]/).slice(-2).join("\\");
                      return (
                      <button
                        key={toggleIdentity}
                        type="button"
                        onClick={() => {
                          setIniSection(toggle.name);
                          setIniEditPath(toggle.ini_path);
                          setIniEditKey(toggle.key);
                          setIniEditBack(toggle.back ?? "");
                          setIniSaveMsg(null);
                        }}
                        className={clsx(
                          "w-full rounded-2xl border p-4 text-left transition hover:border-white/25",
                          iniSection === toggle.name && iniEditPath === toggle.ini_path
                            ? "border-white/25 bg-white/10"
                            : "border-white/8 bg-slate-950/35",
                        )}
                      >
                        <p className="text-sm font-medium text-white">{toggle.name}</p>
                        <p className="mt-1 text-xs text-slate-400">
                          {toggleFileLabel} · key: {toggle.key}
                          {toggle.back ? ` / back: ${toggle.back}` : ""}
                        </p>
                      </button>
                      );
                    }) : (
                      <p className="text-sm text-slate-400">No toggle key sections found in this mod’s INI files.</p>
                    )}

                    {iniSection && iniEditPath ? (
                      <div className="mt-3 rounded-2xl border border-white/8 bg-slate-950/35 p-4 space-y-3">
                        <p className="text-xs uppercase tracking-[0.2em] text-slate-400">
                          Editing [{iniSection}] · {iniEditPath.split(/[\\/]/).slice(-2).join("\\")}
                        </p>
                        <label className="block">
                          <span className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Forward key</span>
                          <input
                            value={iniEditKey}
                            onChange={(e) => { setIniEditKey(e.currentTarget.value); }}
                            className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 font-mono text-sm text-white"
                            placeholder="e.g. VK_UP"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[10px] uppercase tracking-[0.2em] text-slate-400">Back key (optional)</span>
                          <input
                            value={iniEditBack}
                            onChange={(e) => { setIniEditBack(e.currentTarget.value); }}
                            className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 font-mono text-sm text-white"
                            placeholder="e.g. VK_DOWN"
                          />
                        </label>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => { void handleSaveIni(); }}
                            disabled={iniSaving || !iniEditKey.trim()}
                            className="rounded-full border border-white/10 bg-white px-4 py-1.5 text-sm font-medium text-slate-950 transition hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-70"
                          >
                            {iniSaving ? "Saving…" : "Save"}
                          </button>
                          {iniSaveMsg ? (
                            <p className={clsx("text-xs", iniSaveMsg === "Saved." ? "text-green-300" : "text-rose-300")}>
                              {iniSaveMsg}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="text-sm text-slate-400">No INI toggle entries loaded for the selected mod.</p>
                )}
              </div>
              </div>
            </div>
          </section>
          )}
        </section>
        </>
        ) : null}

        {activeTab === "settings" || activeTab === "fixes" || activeTab === "downloads" ? (
        <section className="mt-6 grid items-start gap-4">
          {activeTab === "settings" ? (
          <section className={clsx("rounded-[28px] p-6", panelClassName)}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className={clsx("flex items-center gap-2 text-xs uppercase tracking-[0.28em]", textMutedClassName)}>
                <Settings2 className="h-4 w-4" />
                {L.settingsEditor}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    void handleSaveSettings();
                  }}
                  disabled={!draftSettings || savingSettings}
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-70"
                >
                  <Save className="h-4 w-4" />
                  {savingSettings ? "Saving..." : L.saveSettings}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void handleCreateAllMissingFolders();
                  }}
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 rounded-full border border-emerald-300/30 bg-emerald-500/20 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-500/30 disabled:cursor-wait disabled:opacity-70"
                >
                  <FolderTree className="h-4 w-4" />
                  {savingSettings ? "Creating missing folders..." : L.createMissingFolders}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCleanCharacterMods()}
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-500/15 px-4 py-2 text-sm font-medium text-amber-100 transition hover:bg-amber-500/25 disabled:cursor-wait disabled:opacity-70"
                >
                  <FolderTree className="h-4 w-4" />
                  {savingSettings ? L.cleaningCharacterFolders : L.cleanCharacterMods}
                </button>
                {devModeEnabled && showInstallRepairSetup ? (
                  <button
                    type="button"
                    onClick={() => {
                      void handleInstallerSetup();
                    }}
                    disabled={savingSettings}
                    className="inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/20 px-4 py-2 text-sm font-medium text-cyan-100 transition hover:bg-cyan-500/30 disabled:cursor-wait disabled:opacity-70"
                  >
                    <Download className="h-4 w-4" />
                    {savingSettings ? "Running install setup..." : L.installRepairSetup}
                  </button>
                ) : null}
                {canMigrateLegacyInstall ? (
                  <button
                    type="button"
                    onClick={() => void handleMigrateLegacyInstall()}
                    disabled={savingSettings}
                    title={L.migrateInstallDescription}
                    className="inline-flex items-center gap-2 rounded-full border border-violet-300/30 bg-violet-500/20 px-4 py-2 text-sm font-medium text-violet-100 transition hover:bg-violet-500/30 disabled:cursor-wait disabled:opacity-70"
                  >
                    <FolderTree className="h-4 w-4" />
                    {L.migrateInstall}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    void handleCreateDesktopShortcut();
                  }}
                  disabled={savingSettings}
                  className="inline-flex items-center gap-2 rounded-full border border-sky-300/30 bg-sky-500/20 px-4 py-2 text-sm font-medium text-sky-100 transition hover:bg-sky-500/30 disabled:cursor-wait disabled:opacity-70"
                >
                  <Link2 className="h-4 w-4" />
                  {savingSettings ? "Creating shortcut..." : L.createShortcut}
                </button>
              </div>
            </div>

            {saveMessage ? <p role={isExperimentalBuild ? "status" : undefined} aria-live={isExperimentalBuild ? "polite" : undefined} className="mt-3 text-sm text-slate-300">{saveMessage}</p> : null}

            <div className="mb-5 rounded-2xl border border-white/8 bg-white/4 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-white">Settings workspace</h2><p className="mt-1 text-xs text-slate-400">Browse settings by topic or search for a section.</p></div><input value={experimentalSettingsSearch} onChange={(event) => setExperimentalSettingsSearch(event.currentTarget.value)} placeholder="Search settings topics..." aria-label="Search settings topics" className="min-w-[220px] flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white sm:max-w-sm" /></div>
                <nav aria-label="Settings sections" className="mt-3 flex flex-wrap gap-2">{visibleExperimentalSettingsNavigation.map((section) => <button key={section.id} type="button" aria-pressed={experimentalSettingsSection === section.id} onClick={() => setExperimentalSettingsSection(section.id)} className={clsx("rounded-full border px-3 py-1.5 text-xs transition", experimentalSettingsSection === section.id ? "border-cyan-300/35 bg-cyan-300/15 text-cyan-100" : "border-white/10 text-slate-300 hover:bg-white/8")}>{section.label}</button>)}</nav>
            </div>

            <div             className="mt-5 space-y-4">
              {showExperimentalSettingsSection("general") ? <section id="experimental-settings-general"               className="rounded-2xl border border-white/8 bg-white/3 p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">General settings</h3>
                <div                 className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">

              <div className="rounded-2xl border border-white/8 bg-white/4 p-4">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.appVersion}</span>
                <p className="mt-3 text-sm text-white">{state?.app_version ?? "—"}</p>
              </div>

              <div className="rounded-2xl border border-white/8 bg-white/4 p-4">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.resourcesVersion}</span>
                <p className="mt-3 text-sm text-white">{draftSettings?.version ?? "—"}</p>
              </div>

              <label className="rounded-2xl border border-white/8 bg-white/4 p-4">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.theme}</span>
                <select
                  value={draftSettings?.theme ?? "dark"}
                  onChange={(event) => {
                    void handleThemeChange(event.currentTarget.value);
                  }}
                  disabled={themeSaving}
                  className="mt-3 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                >
                  <option value="dark">dark</option>
                  <option value="light">light</option>
                  <option value="game">game</option>
                </select>
              </label>

              <label className="rounded-2xl border border-white/8 bg-white/4 p-4">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.lastSelectedGame}</span>
                <select
                  value={draftSettings?.last_selected_game ?? highlightedGame}
                  onChange={(event) => {
                    const nextGame = event.currentTarget.value as GameKey;
                    setActiveGame(nextGame);
                    updateDraftSettings((current) => ({ ...current, last_selected_game: nextGame }));
                  }}
                  className="mt-3 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                >
                  {GAME_ORDER.map((gameId) => (
                    <option key={gameId} value={gameId}>
                      {GAMES[gameId].name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="rounded-2xl border border-white/8 bg-white/4 p-4">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.gameSelectorPosition}</span>
                <select
                  value={gameSelectorPosition}
                  onChange={(event) => {
                    const position = event.currentTarget.value as "left" | "right";
                    updateDraftSettings((current) => ({ ...current, game_selector_position: position }));
                  }}
                  className="mt-3 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                >
                  <option value="left">{L.gameSelectorLeft}</option>
                  <option value="right">{L.gameSelectorRight}</option>
                </select>
              </label>

              <label className="rounded-2xl border border-white/8 bg-white/4 p-4">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.language}</span>
                <select
                  value={draftSettings?.language ?? "en"}
                  onChange={(event) => {
                    const nextLanguage = event.currentTarget.value as "en" | "de";
                    updateDraftSettings((current) => ({ ...current, language: nextLanguage }));
                  }}
                  className="mt-3 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                >
                  <option value="en">English</option>
                  <option value="de">Deutsch</option>
                </select>
              </label>
                </div>
                <div className="mt-5 border-t border-white/10 pt-4">
                  <h4 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Updates & interaction</h4>
                  <div                   className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <label className="rounded-2xl border border-white/8 bg-white/4 p-4 sm:col-span-2 xl:col-span-3">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.updateInteraction}</span>
                <div className="mt-3 space-y-2 text-sm text-slate-200">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draftSettings?.dev_mode ?? false)}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({ ...current, dev_mode: nextValue }));
                      }}
                    />
                    {L.devMode}
                  </label>
                  <p className="rounded-xl border border-amber-300/35 bg-amber-500/12 px-3 py-2 text-xs text-amber-100">
                    {L.devModeWarning}
                  </p>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draftSettings?.auto_check_updates)}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({ ...current, auto_check_updates: nextValue }));
                      }}
                    />
                    {L.autoCheckUpdates}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draftSettings?.right_click_toggle_mods)}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({ ...current, right_click_toggle_mods: nextValue }));
                      }}
                    />
                    {L.rightClickToggle}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draftSettings?.remember_web_sessions)}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({ ...current, remember_web_sessions: nextValue }));
                      }}
                    />
                    {L.rememberSessions}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draftSettings?.enable_login_helper_hints)}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({ ...current, enable_login_helper_hints: nextValue }));
                      }}
                    />
                    {L.loginHints}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draftSettings?.enable_web_adblocker)}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({ ...current, enable_web_adblocker: nextValue }));
                      }}
                    />
                    {L.adblock}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={removeDownloadedStockFixesAfterUpdate}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({
                          ...current,
                          remove_downloaded_stock_fixes_after_update: nextValue,
                        }));
                      }}
                    />
                    {L.removeStockFixes}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draftSettings?.show_modding_sides_tab ?? true)}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({ ...current, show_modding_sides_tab: nextValue }));
                      }}
                    />
                    {L.showModdingTabs}
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(draftSettings?.show_nextcloud_tabs ?? true)}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.checked;
                        updateDraftSettings((current) => ({ ...current, show_nextcloud_tabs: nextValue }));
                      }}
                    />
                    {L.showCloudTabs}
                  </label>
                </div>
              </label>

                </div>
                </div>
              </section> : null}

              {showExperimentalSettingsSection("layout") ? (
                <section id="experimental-settings-layout" className="rounded-2xl border border-white/8 bg-white/3 p-4" aria-labelledby="experimental-layout-heading">
                  <div>
                    <h3 id="experimental-layout-heading" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Layout</h3>
                    <p className="mt-1 text-xs text-slate-400">Choose the launcher arrangement and the character grid style.</p>
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    {EXPERIMENTAL_LAYOUTS.map((layout) => (
                      <button
                        key={layout.id}
                        type="button"
                        aria-pressed={experimentalLayout === layout.id}
                        onClick={() => setExperimentalLayout(layout.id)}
                        className={clsx(
                          "rounded-2xl border p-3 text-left transition",
                          experimentalLayout === layout.id
                            ? "border-cyan-300/45 bg-cyan-300/10 ring-1 ring-cyan-300/20"
                            : "border-white/10 bg-slate-950/30 hover:border-white/25 hover:bg-white/5",
                        )}
                      >
                        <div aria-hidden="true" className={clsx("layout-preview", `layout-preview-${layout.id}`)}>
                          <span />
                          <span />
                          <span />
                        </div>
                        <span className="mt-3 block text-sm font-semibold text-white">{layout.name}</span>
                        <span className="mt-1 block text-xs leading-5 text-slate-400">{layout.description}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-5 border-t border-white/10 pt-4">
                    <h4 className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Manager view</h4>
                    <p className="mt-1 text-xs text-slate-400">Choose how characters are shown in the Manager.</p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                      {EXPERIMENTAL_CHARACTER_LAYOUTS.map((layout) => (
                        <button
                          key={layout.id}
                          type="button"
                          aria-pressed={experimentalCharacterLayout === layout.id}
                          onClick={() => setExperimentalCharacterLayout(layout.id)}
                          className={clsx(
                            "rounded-2xl border p-3 text-left transition",
                            experimentalCharacterLayout === layout.id
                              ? "border-cyan-300/45 bg-cyan-300/10 ring-1 ring-cyan-300/20"
                              : "border-white/10 bg-slate-950/30 hover:border-white/25 hover:bg-white/5",
                          )}
                        >
                          <div aria-hidden="true" className={clsx("manager-layout-preview", `manager-layout-preview-${layout.id}`)}>
                            <span />
                            <span />
                            <span />
                            <span />
                          </div>
                          <span className="mt-3 block text-sm font-semibold text-white">{layout.name}</span>
                          <span className="mt-1 block text-xs leading-5 text-slate-400">{layout.description}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              ) : null}

              {showExperimentalSettingsSection("web") ? <section id="experimental-settings-web"               className="rounded-2xl border border-white/8 bg-white/3 p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Web & sign-in</h3>
                <div                 className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <section className="rounded-2xl border border-white/8 bg-white/4 p-4 sm:col-span-2 xl:col-span-3">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.quickLoginSave}</span>
                <p className="mt-2 text-xs text-slate-400">
                  {L.quickLoginDesc}
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="rounded-xl border border-white/8 bg-slate-950/45 p-3">
                    <span className="text-[11px] uppercase tracking-[0.16em] text-slate-400">GameBanana Username</span>
                    <input
                      value={draftSettings?.gamebanana_saved_username ?? ""}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.value;
                        updateDraftSettings((current) => ({ ...current, gamebanana_saved_username: nextValue }));
                      }}
                      className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                      placeholder="username or email"
                    />
                  </label>
                  <label className="rounded-xl border border-white/8 bg-slate-950/45 p-3">
                    <span className="text-[11px] uppercase tracking-[0.16em] text-slate-400">GameBanana Password</span>
                    <input
                      type="password"
                      value={draftSettings?.gamebanana_saved_password ?? ""}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.value;
                        updateDraftSettings((current) => ({ ...current, gamebanana_saved_password: nextValue }));
                      }}
                      className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                      placeholder="saved password"
                    />
                  </label>
                  <label className="rounded-xl border border-white/8 bg-slate-950/45 p-3">
                    <span className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Arca Username</span>
                    <input
                      value={draftSettings?.arca_saved_username ?? ""}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.value;
                        updateDraftSettings((current) => ({ ...current, arca_saved_username: nextValue }));
                      }}
                      className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                      placeholder="username or email"
                    />
                  </label>
                  <label className="rounded-xl border border-white/8 bg-slate-950/45 p-3">
                    <span className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Arca Password</span>
                    <input
                      type="password"
                      value={draftSettings?.arca_saved_password ?? ""}
                      onChange={(event) => {
                        const nextValue = event.currentTarget.value;
                        updateDraftSettings((current) => ({ ...current, arca_saved_password: nextValue }));
                      }}
                      className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                      placeholder="saved password"
                    />
                  </label>
                </div>
              </section>

                </div>
              </section> : null}

              {showExperimentalSettingsSection("developer") ? <section id="experimental-settings-developer"               className="rounded-2xl border border-white/8 bg-white/3 p-4">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Developer settings</h3>
                <div                 className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <section className="rounded-2xl border border-white/8 bg-white/4 p-4 sm:col-span-2 xl:col-span-3">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{L.devModeSection}</span>
                <div className="mt-3 space-y-2 text-sm text-slate-200">
                  <p className="rounded-xl border border-amber-300/35 bg-amber-500/12 px-3 py-2 text-xs text-amber-100">
                    {L.devModeWarning}
                  </p>
                  {Boolean(draftSettings?.dev_mode ?? false) ? (
                    <>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={showInstallRepairSetup}
                          onChange={(event) => {
                            const nextValue = event.currentTarget.checked;
                            updateDraftSettings((current) => ({
                              ...current,
                              dev_show_install_repair: nextValue,
                            }));
                          }}
                        />
                        {L.showInstallRepair}
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(draftSettings?.dev_show_presets ?? false)}
                          onChange={(event) => {
                            const nextValue = event.currentTarget.checked;
                            updateDraftSettings((current) => ({ ...current, dev_show_presets: nextValue }));
                          }}
                        />
                        {L.showPresets}
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(draftSettings?.dev_show_model_viewer ?? false)}
                          onChange={(event) => {
                            const nextValue = event.currentTarget.checked;
                            updateDraftSettings((current) => ({ ...current, dev_show_model_viewer: nextValue }));
                          }}
                        />
                        {L.showModelViewer}
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(draftSettings?.show_discord_tab ?? true)}
                          onChange={(event) => {
                            const nextValue = event.currentTarget.checked;
                            updateDraftSettings((current) => ({ ...current, show_discord_tab: nextValue }));
                          }}
                        />
                        {L.showDiscord}
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(draftSettings?.dev_use_image_background ?? false)}
                          onChange={(event) => {
                            const nextValue = event.currentTarget.checked;
                            updateDraftSettings((current) => ({ ...current, dev_use_image_background: nextValue }));
                          }}
                        />
                        {L.useImageBg}
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={Boolean(draftSettings?.dev_use_all_backgrounds ?? false)}
                          onChange={(event) => {
                            const nextValue = event.currentTarget.checked;
                            updateDraftSettings((current) => ({ ...current, dev_use_all_backgrounds: nextValue }));
                          }}
                        />
                        {L.useAllBg}
                      </label>
                      <p className="text-xs text-slate-400">
                        {language === "de"
                          ? `Charakter-Bilder: ${state?.exe_dir ?? "<exe-dir>"}\\app\\icons\\<spiel>. Dateinamen müssen Charakter-IDs entsprechen.`
                          : `Character artwork: ${state?.exe_dir ?? "<exe-dir>"}/app/icons/<game>/. Filenames must match character IDs.`}
                      </p>
                      {Boolean(draftSettings?.dev_use_image_background ?? false) ? (
                        <p className="text-xs text-slate-400">
                          Active background file: {devBackgroundPath ?? "none detected in selected app folder"}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                  <p className="mt-3 text-xs text-slate-400">
                    {language === "de"
                      ? `Eigenes App-Symbol: ${state?.exe_dir ?? "<exe-dir>"}\\app\\icons\\mm.ico, mm.png, mm.jpg oder mm.webp. Wird auf Fenster sowie passende Desktop-, Startmenü- und Taskleisten-Verknüpfungen angewendet.`
                      : `Custom app icon: ${state?.exe_dir ?? "<exe-dir>"}/app/icons/mm.ico, mm.png, mm.jpg, or mm.webp. Applied to the app window and matching desktop, Start Menu, and pinned taskbar shortcuts.`}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">Icon status: {devIconStatus ?? "not applied yet"}</p>
                  <button
                    type="button"
                    onClick={() => void handleRefreshAppIcon()}
                    className="mt-2 rounded-full border border-white/10 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-white/8"
                  >
                    Apply icon / restore default
                  </button>
                </div>
              </section>
                </div>
              </section> : null}
            </div>

            {showExperimentalSettingsSection("paths") ? <section id="experimental-settings-paths"             className="rounded-2xl border border-white/8 bg-white/3 p-4">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Mod paths</h3>
              <div className="mt-4 grid gap-4 xl:grid-cols-2">
              {GAME_ORDER.map((gameId) => (
                <label key={gameId} className="rounded-2xl border border-white/8 bg-white/4 p-4">
                  <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{GAMES[gameId].name} Mod Path</span>
                  <div className="mt-3 flex gap-2">
                    <input
                      value={draftSettings?.mod_paths[gameId] ?? ""}
                      onChange={(event) => {
                        const nextPath = event.currentTarget.value;
                        updateDraftSettings((current) => ({
                          ...current,
                          mod_paths: {
                            ...current.mod_paths,
                            [gameId]: nextPath,
                          },
                        }));
                      }}
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 font-mono text-sm text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void (async () => {
                          const selected = await pickFolder(draftSettings?.mod_paths[gameId]);
                          if (!selected) return;
                          updateDraftSettings((current) => ({
                            ...current,
                            mod_paths: {
                              ...current.mod_paths,
                              [gameId]: selected,
                            },
                          }));
                        })();
                      }}
                      className="shrink-0 rounded-full border border-white/10 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/8"
                    >
                      Browse
                    </button>
                  </div>
                </label>
              ))}
            </div>

            </section> : null}

            {showExperimentalSettingsSection("cloud") ? <section id="experimental-settings-cloud"             className="rounded-2xl border border-white/8 bg-white/3 p-4">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">Cloud links</h3>
              <div className="mt-4 grid gap-4 xl:grid-cols-2">
              {GAME_ORDER.map((gameId) => (
                <label key={`nextcloud-${gameId}`} className="rounded-2xl border border-white/8 bg-white/4 p-4">
                  <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{GAMES[gameId].name} Cloud Public Share Link</span>
                  <input
                    value={draftSettings?.nextcloud_links?.[gameId] ?? ""}
                    onChange={(event) => {
                      const nextLink = event.currentTarget.value;
                      updateDraftSettings((current) => ({
                        ...current,
                        nextcloud_links: {
                          ...(current.nextcloud_links ?? { gi: "", hsr: "", wuwa: "", zzz: "", end: "", sp: "" }),
                          [gameId]: nextLink,
                        },
                      }));
                    }}
                    placeholder="https://nextcloud.example.com/s/..."
                    className="mt-3 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 font-mono text-sm text-white"
                  />
                </label>
              ))}
            </div>

            <label className="mt-4 block rounded-2xl border border-white/8 bg-white/4 p-4">
              <span className="text-xs uppercase tracking-[0.2em] text-slate-400">Cloud Side Global Link</span>
              <input
                value={draftSettings?.nextcloud_side_link ?? ""}
                onChange={(event) => {
                  const nextLink = event.currentTarget.value;
                  updateDraftSettings((current) => ({
                    ...current,
                    nextcloud_side_link: nextLink,
                  }));
                }}
                placeholder="https://nextcloud.example.com/s/..."
                className="mt-3 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 font-mono text-sm text-white"
              />
            </label>
            </section> : null}
          </section>
          ) : null}

          {activeTab === "downloads" ? (
          <section className={clsx("rounded-[28px] p-6", panelClassName)}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className={clsx("flex items-center gap-2 text-xs uppercase tracking-[0.28em]", textMutedClassName)}>
                <HardDriveDownload className="h-4 w-4" />
                Download Session
              </div>
              {lastDownloadFolder ? (
                <button
                  type="button"
                  onClick={() => {
                    void handleOpenInExplorer(lastDownloadFolder);
                  }}
                  className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-white/8"
                >
                  Open Last Download Folder
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleInstallDownloadedFile()}
                disabled={installingDownloadedFile}
                className="inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-500/18 px-4 py-2 text-sm font-medium text-amber-100 transition hover:bg-amber-500/28 disabled:cursor-wait disabled:opacity-70"
              >
                {installingDownloadedFile ? "Installing..." : L.installDownloadedFile}
              </button>
            </div>

            <p className="mt-3 text-sm text-slate-300/80">
              Active and completed downloads for this app session from Mod-Browser, GameBanana, Arca, Discord, and Cloud tabs. This list resets when the app is closed.
            </p>
            {downloadInstallError ? (
              <p className="mt-3 rounded-2xl border border-rose-300/20 bg-rose-400/10 p-3 text-sm text-rose-100">
                {downloadInstallError}
              </p>
            ) : null}

            <div className="mt-4 space-y-3">
              {downloadRecords.length === 0 ? (
                <p className="rounded-2xl border border-white/8 bg-white/4 p-4 text-sm text-slate-400">
                  No downloads in this session yet.
                </p>
              ) : (
                downloadRecords.map((entry) => (
                  <article key={entry.id} className="rounded-2xl border border-white/8 bg-white/4 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">{entry.modName}</p>
                        <p className="mt-1 text-xs text-slate-400">{entry.fileName}</p>
                        <p className="mt-1 text-[11px] uppercase tracking-[0.18em] text-slate-500">{formatDownloadSourceLabel(entry.source)}</p>
                        <p className="mt-1 break-all font-mono text-[11px] text-slate-500">{entry.destinationPath}</p>
                      </div>
                      <span
                        className={clsx(
                          "rounded-full px-3 py-1 text-[10px] uppercase tracking-[0.2em]",
                          entry.status === "done"
                            ? "border border-emerald-300/30 bg-emerald-500/15 text-emerald-100"
                            : entry.status === "error"
                              ? "border border-rose-300/30 bg-rose-500/15 text-rose-100"
                              : "border border-cyan-300/30 bg-cyan-500/15 text-cyan-100",
                        )}
                      >
                        {entry.status === "downloading" ? "Downloading" : entry.status === "done" ? "Installed" : "Failed"}
                      </span>
                    </div>

                    {entry.message ? <p className="mt-2 text-xs text-rose-300">{entry.message}</p> : null}

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void handleOpenInExplorer(entry.destinationPath);
                        }}
                        className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-white/8"
                      >
                        Open Destination
                      </button>
                      {entry.installedPath ? (
                        <button
                          type="button"
                          onClick={() => {
                            void handleOpenInExplorer(entry.installedPath!);
                          }}
                          className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-white/8"
                        >
                          Open Mod Folder
                        </button>
                      ) : null}
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
          ) : null}

          {activeTab === "fixes" ? (
          <aside className={clsx("rounded-[28px] p-6", panelClassName)}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className={clsx("flex items-center gap-2 text-xs uppercase tracking-[0.28em]", textMutedClassName)}>
                <Gamepad2 className="h-4 w-4" />
                Fixes Panel
              </div>
              <label className="min-w-[220px] rounded-2xl border border-white/8 bg-white/4 p-3">
                <span className="text-xs uppercase tracking-[0.2em] text-slate-400">Active Game</span>
                <select
                  value={highlightedGame}
                  onChange={(event) => {
                    void handleGameSelect(event.currentTarget.value as GameKey);
                    void loadFixes(event.currentTarget.value as GameKey);
                  }}
                  className={clsx(
                    "mt-3 w-full rounded-xl border px-3 py-2 text-sm",
                    themeMode === "light"
                      ? "border-slate-300 bg-white text-slate-900"
                      : "border-white/10 bg-slate-950/60 text-white",
                  )}
                  style={
                    isGameTheme
                      ? {
                          borderColor: gameAccentMedium,
                          backgroundColor: gameAccentSoft,
                          color: "#eaf6ff",
                        }
                      : undefined
                  }
                >
                  {GAME_ORDER.map((gameId) => (
                    <option key={gameId} value={gameId} style={{ backgroundColor: "#f8fafc", color: "#0f172a" }}>{GAMES[gameId].name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {RABBITFX_URLS[highlightedGame] ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      void handleOpenRabbitFx(highlightedGame);
                    }}
                    className="rounded-full border border-white/10 px-4 py-2 text-xs text-slate-200 transition hover:bg-white/8"
                  >
                    Open RabbitFX ↗
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleInstallLatestRabbitFx(highlightedGame);
                    }}
                    className="rounded-full border border-cyan-300/30 bg-cyan-500/20 px-4 py-2 text-xs text-cyan-100 transition hover:bg-cyan-500/30"
                  >
                    {`Install RabbitFX for ${GAMES[highlightedGame].name}`}
                  </button>
                </>
              ) : null}
              {highlightedGame === "gi" ? (
                <button
                  type="button"
                  onClick={() => {
                    void handleInstallGiOrfixTexFx();
                  }}
                  className="rounded-full border border-emerald-300/30 bg-emerald-500/20 px-4 py-2 text-xs text-emerald-100 transition hover:bg-emerald-500/30"
                >
                  Install ORFix + TexFx for Genshin
                </button>
              ) : null}
            </div>
            <p className="mt-2 text-xs text-slate-300/80">
              Installs the latest RabbitFX main file into BufferValues for the selected game, and disables older RabbitFX folders first to avoid duplicate active versions.
            </p>
            {highlightedGame === "gi" ? (
              <p className="mt-1 text-xs text-slate-300/80">
                ORFix + TexFx downloads TexFx from GameBanana and ORFix/ORFixAPI ini files from LeoTools, then saves them into Genshin BufferValues.
              </p>
            ) : null}
            <label className="mt-5 block rounded-2xl border border-white/8 bg-white/4 p-4">
              <span className="text-xs uppercase tracking-[0.2em] text-slate-400">{highlightedGameConfig.name} Script Target</span>
              <div className="mt-3 flex gap-2">
                <input
                  value={draftSettings?.script_targets[highlightedGame] ?? ""}
                  onChange={(event) => {
                    const nextPath = event.currentTarget.value;
                    updateDraftSettings((current) => ({
                      ...current,
                      script_targets: {
                        ...current.script_targets,
                        [highlightedGame]: nextPath,
                      },
                    }));
                  }}
                  placeholder={currentModRoot || "Target path"}
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 font-mono text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    void (async () => {
                      const selected = await pickFolder(draftSettings?.script_targets[highlightedGame]);
                      if (!selected) return;
                      updateDraftSettings((current) => ({
                        ...current,
                        script_targets: {
                          ...current.script_targets,
                          [highlightedGame]: selected,
                        },
                      }));
                    })();
                  }}
                  className="shrink-0 rounded-full border border-white/10 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/8"
                >
                  Browse
                </button>
              </div>
            </label>

            <div className="mt-4 rounded-2xl border border-white/8 bg-white/4 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Available Scripts</p>
                <button
                  type="button"
                  onClick={() => {
                    void loadFixes(highlightedGame);
                  }}
                  className="rounded-full border border-white/10 px-3 py-1 text-xs text-slate-200 transition hover:bg-white/8"
                >
                  Refresh
                </button>
              </div>
              <div className="mt-4 max-h-[42vh] space-y-3 overflow-y-auto pr-1">
                <p className="rounded-xl border border-cyan-300/15 bg-cyan-400/5 px-3 py-2 text-xs leading-5 text-slate-300">
                  {L.fixLaunchDescription}
                </p>
                {fixesLoading ? (
                  <p className="text-sm text-slate-300">Loading fixes...</p>
                ) : fixesPanel?.scripts.length ? (
                  fixesPanel.scripts.map((script) => (
                    <div key={script.name} className="rounded-2xl border border-white/8 bg-slate-950/35 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white" title={script.name}>{script.name}</p>
                          <p className="mt-1 text-xs uppercase tracking-[0.2em] text-slate-400">{script.kind}</p>
                        </div>
                        <div className="shrink-0 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void handleLaunchFixFromSource(script.name);
                            }}
                            disabled={launchingFixSource === script.name}
                            className="rounded-full border border-emerald-300/30 bg-emerald-400/18 px-4 py-2 text-sm font-medium text-emerald-100 transition hover:bg-emerald-400/28 disabled:cursor-wait disabled:opacity-70"
                            title={language === "de"
                              ? "Startet den Fix aus dem Ressourcenordner. Für Tools mit eigener GUI und Ordnerauswahl."
                              : "Launches this fix from its resources folder. Use this for tools with their own GUI and directory picker."}
                          >
                            {launchingFixSource === script.name ? "Launching..." : "Launch"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void handleRunFix(script.name);
                            }}
                            disabled={runningFix === script.name || !activeScriptTarget}
                            className="rounded-full border border-white/10 bg-white px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-70"
                            title={language === "de"
                              ? "Startet den Fix mit dem im Kopfbereich gewählten Ordner als Arbeitsverzeichnis."
                              : "Runs this fix with the directory selected in the header as its working directory. Use this for fixes run inside a broken mod folder."}
                          >
                            {runningFix === script.name ? "Starting..." : "Run"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-slate-400">No .py or .exe scripts found for this game.</p>
                )}
              </div>
            </div>

            <div className="mt-4 rounded-2xl border border-white/8 bg-white/4 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Shared Fixes Info</p>
              <pre className="mt-3 max-h-56 overflow-y-auto whitespace-pre-wrap text-sm leading-6 text-slate-300/82">
                {fixesPanel?.info_text ?? "No info loaded."}
              </pre>
            </div>

          </aside>
          ) : null}
        </section>
        ) : null}
          </>
        )}
      </div>
    </main>
  );
}

export default App;
