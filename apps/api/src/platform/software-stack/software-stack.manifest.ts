// What is INSTALLED, as the build saw it — the generated manifest, bundled into server.js and
// worker.js (scripts/gen-software-stack.mjs). Nothing is read from disk at runtime: the bundler
// inlines the JSON, as it inlines package.json for APP_VERSION.
//
// Parsed ONCE, at module load, against the schema below: a malformed or hand-edited file fails the
// boot and every test loudly, rather than drawing a page of half-truths. The spec beside this file
// also holds the committed file to what the generator builds from the repository today.
import { z } from 'zod';
import manifestJson from './software-stack.manifest.generated.json';

const DirectDependencySchema = z.object({
  workspace: z.string(),
  name: z.string().min(1),
  type: z.enum(['prod', 'dev', 'optional', 'peer']),
  range: z.string(),
  path: z.string().nullable(),
  version: z.string().nullable(),
});

/** `[name, version, flags, via]` — flags: 1 dev, 2 optional, 4 devOptional; via indexes directNames. */
const PackageRowSchema = z.tuple([
  z.string().min(1),
  z.string().min(1),
  z.number().int().min(0).max(7),
  z.array(z.number().int().min(0)),
]);

const ImageSchema = z.object({ file: z.string(), image: z.string().min(1), tag: z.string() });

export const SoftwareStackManifestSchema = z
  .object({
    $comment: z.string(),
    schemaVersion: z.literal(1),
    hash: z.string().regex(/^[0-9a-f]{16}$/),
    declared: z.object({
      node: z.string().nullable(),
      nvmrc: z.string().nullable(),
      npm: z.string().nullable(),
    }),
    directNames: z.array(z.string().min(1)),
    direct: z.array(DirectDependencySchema),
    packages: z.array(PackageRowSchema),
    python: z.object({
      runtime: z
        .object({
          file: z.string(),
          image: z.string(),
          tag: z.string(),
          cycle: z.string().nullable(),
        })
        .nullable(),
      packages: z.array(
        z.object({
          name: z.string().min(1),
          version: z.string().nullable(),
          spec: z.string().optional(),
        }),
      ),
    }),
    images: z.array(ImageSchema),
    waivers: z.array(
      z.object({
        id: z.string().min(1),
        package: z.string().min(1),
        until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      }),
    ),
  })
  .superRefine((manifest, ctx) => {
    // Every `via` must point at a name that exists, or a row would name the wrong dependency.
    const names = manifest.directNames.length;
    manifest.packages.forEach((row, index) => {
      if (row[3].some((via) => via >= names)) {
        ctx.addIssue({
          code: 'custom',
          path: ['packages', index, 3],
          message: 'via points past directNames',
        });
      }
    });
  });

export type SoftwareStackManifest = z.infer<typeof SoftwareStackManifestSchema>;
export type SoftwareStackPackageRow = SoftwareStackManifest['packages'][number];

/** Parses a manifest, throwing on any shape the page could not trust. */
export const parseSoftwareStackManifest = (raw: unknown): SoftwareStackManifest =>
  SoftwareStackManifestSchema.parse(raw);

/** The manifest bundled with this build. */
export const SOFTWARE_STACK_MANIFEST: SoftwareStackManifest =
  parseSoftwareStackManifest(manifestJson);
