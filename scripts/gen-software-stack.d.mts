// Types for the software-stack manifest generator, so the api specs that import it typecheck with
// the rest. The script itself is plain ESM, like every other generator under `scripts/`.

/** The kind of a direct dependency, from the package.json field that declares it. */
export type DirectDependencyType = 'prod' | 'dev' | 'optional' | 'peer';

export interface DirectDependency {
  /** The declaring folder, repo-relative; '' is the repository root. */
  workspace: string;
  name: string;
  type: DirectDependencyType;
  /** The range exactly as the package.json writes it. */
  range: string;
  /** The lockfile path it resolves to; null for a manifest outside the lockfile. */
  path: string | null;
  /** The installed version; outside the lockfile, the exact pin or null. */
  version: string | null;
}

/** `[name, version, flags, via]` — `via` indexes `directNames`. */
export type PackageRow = [string, string, number, number[]];

export interface PythonPackage {
  name: string;
  version: string | null;
  /** The requirement's spec when it is not an exact `==` pin. */
  spec?: string;
}

export interface ContainerImage {
  file: string;
  image: string;
  tag: string;
}

export interface SoftwareStackManifestFile {
  $comment: string;
  schemaVersion: 1;
  hash: string;
  declared: { node: string | null; nvmrc: string | null; npm: string | null };
  directNames: string[];
  direct: DirectDependency[];
  packages: PackageRow[];
  python: {
    runtime: { file: string; image: string; tag: string; cycle: string | null } | null;
    packages: PythonPackage[];
  };
  images: ContainerImage[];
  waivers: { id: string; package: string; until: string }[];
}

/** A lockfile v3 entry, as far as the generator reads one. */
export interface LockEntry {
  name?: string;
  version?: string;
  link?: boolean;
  dev?: boolean;
  optional?: boolean;
  devOptional?: boolean;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  workspaces?: string[];
  [field: string]: unknown;
}

export interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  engines?: Record<string, string>;
  [field: string]: unknown;
}

export interface SoftwareStackInputs {
  lock: { packages: Record<string, LockEntry>; [field: string]: unknown };
  /** Keyed by repo-relative path, one per file of `MANIFEST_FILES` that exists. */
  manifests: Record<string, PackageJson>;
  requirements: string | null;
  dockerfiles: Record<string, string | null>;
  compose: string | null;
  waivers: { advisories?: { id: string; package: string; until: string }[] } | null;
  nvmrc: string | null;
}

/** Absolute path of the repository root. */
export const ROOT: string;
/** Every package.json in the repository, repo-relative. */
export const MANIFEST_FILES: readonly string[];
export const REQUIREMENTS_FILE: string;
export const DOCKER_FILES: readonly string[];
export const COMPOSE_FILE: string;
export const WAIVERS_FILE: string;
export const PYTHON_DOCKERFILE: string;
/** Repo-relative path of the generated JSON. */
export const MANIFEST_TARGET: string;
export const MANIFEST_COMMENT: string;
export const FLAG_DEV: 1;
export const FLAG_OPTIONAL: 2;
export const FLAG_DEV_OPTIONAL: 4;

export function readInputs(root?: string): SoftwareStackInputs;
export function nameAtPath(path: string): string | null;
export function resolveFrom(
  packages: Record<string, LockEntry>,
  from: string,
  name: string,
): string | null;
export function parseRequirements(text: string | null): PythonPackage[];
export function parseDockerfileImages(text: string | null): { image: string; tag: string }[];
export function parseComposeImages(text: string | null): { image: string; tag: string }[];
export function cycleOfTag(tag: string): string | null;
export function manifestHash(content: unknown): string;
export function buildSoftwareStackManifest(inputs: SoftwareStackInputs): SoftwareStackManifestFile;
export function renderManifest(manifest: SoftwareStackManifestFile): string;
