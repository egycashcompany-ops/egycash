// The D7 template editor: structured sections (header/body/footer) in TipTap, signature
// blocks, the variable browser (insert-at-caret) and the SERVER sample preview (A18 —
// the same renderer that generates contracts). Version rules surface as banners:
// published versions fork the next draft on save (A17/A19), archived versions are
// read-only (clone instead), and only a draft can publish.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { type Editor } from '@tiptap/react';
import {
  type ContractTemplateKind,
  type ContractTemplateLanguage,
  type Locale,
  type SignatureBlock,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import {
  Button,
  Card,
  Checkbox,
  CardBody,
  CardHeader,
  Dialog,
  Field,
  Input,
  LoadingState,
  Select,
  toast,
} from '../../../../shared/ui';
import { localized } from '../../../../shared/lib/format';
import { isPaperSettingIssue, previewContract } from '../api/contract-api';
import {
  useContractTemplate,
  useContractTypes,
  useContractVariables,
  useCreateContractTemplate,
  usePublishContractTemplate,
  useTemplateVersions,
  useUpdateContractTemplate,
} from '../api/contract-queries';
import { RichTextSection } from '../components/RichTextSection';
import { VariableBrowser } from '../components/VariableBrowser';
import { TemplateStatusBadge } from '../components/ContractStatusBadge';
import { useJobTitleReferenceOptions } from '../../../organization/shared/references';

const slug = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'signer';

/** Rich-text "empty": the editor leaves `<p></p>` behind — that is still an empty body. */
const isBlankHtml = (html: string): boolean =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .trim() === '';

export const TemplateEditorPage = (): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The variables' labels — an issue about a company fact is worded with its label (A29).
  const { data: catalog } = useContractVariables();
  const { id = '' } = useParams();
  const isNew = id === '';

  const { data: existing, isLoading } = useContractTemplate(id);
  const { data: types } = useContractTypes();
  const { data: versions } = useTemplateVersions(existing?.key ?? '');
  const create = useCreateContractTemplate();
  const update = useUpdateContractTemplate();
  const publish = usePublishContractTemplate();

  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [language, setLanguage] = useState<ContractTemplateLanguage>('ar');
  const [contractTypeId, setContractTypeId] = useState('');
  // A27 — a contract or a hiring form, which jobs print it, and where it falls in the set.
  const [kind, setKind] = useState<ContractTemplateKind>('contract');
  const [allJobs, setAllJobs] = useState(true);
  const [jobTitleIds, setJobTitleIds] = useState<string[]>([]);
  const [printOrder, setPrintOrder] = useState('100');
  const { data: jobTitles = [] } = useJobTitleReferenceOptions();
  const [header, setHeader] = useState('');
  const [body, setBody] = useState('');
  const [footer, setFooter] = useState('');
  const [signatures, setSignatures] = useState<SignatureBlock[]>([
    { key: 'employer', label: 'الطرف الأول' },
    { key: 'employee', label: 'الطرف الثاني' },
  ]);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<{ html: string; issues: { placeholder: string; reason: string }[] } | null>(null);
  const [activeEditor, setActiveEditor] = useState<Editor | null>(null);
  const [loadedId, setLoadedId] = useState('');

  // Hydrate from the loaded version (also after save navigations).
  useEffect(() => {
    if (existing === undefined || loadedId === existing.id) return;
    setLoadedId(existing.id);
    setNameAr(existing.name.ar);
    setNameEn(existing.name.en);
    setLanguage(existing.language);
    setContractTypeId(existing.contractTypeId ?? '');
    setKind(existing.kind);
    setAllJobs(existing.allJobs);
    setJobTitleIds(existing.jobTitleIds);
    setPrintOrder(String(existing.printOrder));
    setHeader(existing.sections.header);
    setBody(existing.sections.body);
    setFooter(existing.sections.footer);
    setSignatures(existing.signatures);
    setDirty(false);
  }, [existing, loadedId]);

  const readOnly = existing?.status === 'archived';
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const mark = <T,>(setter: (v: T) => void) => (v: T): void => {
    setter(v);
    setDirty(true);
  };

  const printFields = (): {
    kind: ContractTemplateKind;
    allJobs: boolean;
    jobTitleIds: string[];
    printOrder: number;
  } => ({
    kind,
    allJobs,
    jobTitleIds: allJobs ? [] : jobTitleIds,
    printOrder: Math.min(999, Math.max(0, Math.round(Number(printOrder) || 0))),
  });

  // Saving a DRAFT is never completeness-gated — a draft is expected to be
  // incomplete while it is being authored. Publish is the only gated action.
  const save = async (): Promise<{ id: string; version: number } | null> => {
    try {
      if (isNew) {
        const created = await create.mutateAsync({
          name: { ar: nameAr, en: nameEn },
          language,
          contractTypeId: kind === 'form' || contractTypeId === '' ? null : contractTypeId,
          sections: { header, body, footer },
          logoFileId: null,
          signatures,
          ...printFields(),
        });
        toast.success(t('contracts.templates.saved'));
        navigate(`/contracts/templates/${created.id}`, { replace: true });
        return { id: created.id, version: created.version };
      }
      const updated = await update.mutateAsync({
        id,
        body: {
          name: { ar: nameAr, en: nameEn },
          contractTypeId: kind === 'form' || contractTypeId === '' ? null : contractTypeId,
          sections: { header, body, footer },
          signatures,
          ...printFields(),
          version: existing?.version ?? 0,
        },
      });
      setDirty(false);
      if (updated.id !== id) {
        // A published version forked the next draft (A17/A19).
        toast.success(t('contracts.templates.forked', { version: String(updated.templateVersion) }));
        navigate(`/contracts/templates/${updated.id}`, { replace: true });
      } else {
        toast.success(t('contracts.templates.saved'));
      }
      return { id: updated.id, version: updated.version };
    } catch {
      return null; // surfaced globally
    }
  };

  // Previews the CURRENT form state — nothing needs to be saved (or even valid) first;
  // unresolved/unknown placeholders come back as issues and are listed, never blocking.
  const doPreview = async (): Promise<void> => {
    try {
      const result = await previewContract({
        inlineTemplate: { language, sections: { header, body, footer }, signatures, kind },
        overrides: [],
      });
      setPreview(result);
    } catch {
      toast.error(t('contracts.templates.previewFailed'));
    }
  };

  const doPublish = async (): Promise<void> => {
    // Publish is the ONLY completeness-gated action; the server enforces the same rule
    // (plus unknown-placeholder checks) — this pre-check just names every missing part
    // in a friendlier way than the 422 would.
    const missing: string[] = [];
    if (nameAr.trim() === '') missing.push(t('contracts.templates.nameAr'));
    if (nameEn.trim() === '') missing.push(t('contracts.templates.nameEn'));
    if (kind === 'contract' && contractTypeId === '') missing.push(t('contracts.columns.type'));
    if (!allJobs && jobTitleIds.length === 0) missing.push(t('contracts.templates.jobs'));
    if (isBlankHtml(body)) missing.push(t('contracts.templates.sectionBody'));
    if (signatures.some((block) => block.label.trim() === '')) missing.push(t('contracts.templates.signatureLabels'));
    if (missing.length > 0) {
      toast.warning(
        t('contracts.templates.publishIncomplete', { list: missing.join(locale === 'ar' ? '، ' : ', ') }),
      );
      return;
    }
    const target = dirty || isNew ? await save() : { id, version: existing?.version ?? 0 };
    if (target === null) return;
    try {
      await publish.mutateAsync(target);
      toast.success(t('contracts.templates.published'));
    } catch {
      // surfaced globally
    }
  };

  if (!isNew && isLoading) return <PageContainer><LoadingState /></PageContainer>;

  return (
    <PageContainer>
      <PageHeader
        title={isNew ? t('contracts.templates.new') : localized({ ar: nameAr, en: nameEn }, locale) || t('contracts.templates.edit')}
        breadcrumbs={[
          { label: t('contracts.module.title'), to: '/contracts' },
          { label: t('contracts.templates.title'), to: '/contracts/templates' },
          { label: isNew ? t('contracts.templates.new') : `v${existing?.templateVersion ?? ''}` },
        ]}
        actions={
          <div className="flex items-center gap-2">
            {existing !== undefined && <TemplateStatusBadge status={existing.status} />}
            <Button variant="secondary" onClick={() => void doPreview()}>
              {t('contracts.templates.preview')}
            </Button>
            {!readOnly && (
              <>
                <Button
                  variant="secondary"
                  loading={create.isPending || update.isPending}
                  onClick={() => void save()}
                >
                  {t('common.save')}
                </Button>
                {(isNew || existing?.status === 'draft' || dirty) && (
                  <Button loading={publish.isPending} onClick={() => void doPublish()}>
                    {t('contracts.templates.publish')}
                  </Button>
                )}
              </>
            )}
          </div>
        }
      />

      {existing?.status === 'published' && (
        <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200">
          {t('contracts.templates.publishedBanner')}
        </div>
      )}
      {readOnly && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          {t('contracts.templates.archivedBanner')}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader title={t('contracts.templates.settings')} />
            <CardBody>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label={t('contracts.templates.nameAr')} required>
                  <Input dir="rtl" value={nameAr} onChange={(e) => mark(setNameAr)(e.target.value)} disabled={readOnly} />
                </Field>
                <Field label={t('contracts.templates.nameEn')} required>
                  <Input dir="ltr" value={nameEn} onChange={(e) => mark(setNameEn)(e.target.value)} disabled={readOnly} />
                </Field>
                <Field
                  label={t('contracts.templates.language')}
                  hint={isNew ? t('contracts.templates.languageHint') : undefined}
                >
                  <Select
                    value={language}
                    onChange={(e) => mark(setLanguage)(e.target.value as ContractTemplateLanguage)}
                    disabled={!isNew}
                  >
                    <option value="ar">{t('contracts.language.ar')}</option>
                    <option value="en">{t('contracts.language.en')}</option>
                  </Select>
                </Field>
                {/* A27 — a contract, or a hiring form printed beside it in «مستندات التعيين». */}
                <Field label={t('contracts.templates.kind')} hint={t('contracts.templates.kindHint')}>
                  <Select
                    value={kind}
                    onChange={(e) => mark(setKind)(e.target.value as ContractTemplateKind)}
                    disabled={readOnly}
                    data-template-kind="true"
                  >
                    <option value="contract">{t('contracts.templates.kinds.contract')}</option>
                    <option value="form">{t('contracts.templates.kinds.form')}</option>
                  </Select>
                </Field>
                {kind === 'contract' && (
                  <Field label={t('contracts.columns.type')} required>
                    <Select
                      value={contractTypeId}
                      onChange={(e) => mark(setContractTypeId)(e.target.value)}
                      disabled={readOnly}
                    >
                      <option value="">—</option>
                      {(types ?? []).filter((x) => x.status === 'active').map((x) => (
                        <option key={x.id} value={x.id}>{localized(x.name, locale)}</option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field label={t('contracts.templates.printOrder')} hint={t('contracts.templates.printOrderHint')}>
                  <Input
                    type="number"
                    min={0}
                    max={999}
                    dir="ltr"
                    value={printOrder}
                    onChange={(e) => mark(setPrintOrder)(e.target.value)}
                    disabled={readOnly}
                  />
                </Field>
                <Field
                  label={t('contracts.templates.jobs')}
                  hint={t('contracts.templates.jobsHint')}
                  className="sm:col-span-2"
                >
                  <div className="space-y-2" data-template-jobs="true">
                    <Checkbox
                      label={t('contracts.templates.allJobs')}
                      checked={allJobs}
                      disabled={readOnly}
                      onChange={(e) => mark(setAllJobs)(e.target.checked)}
                    />
                    {!allJobs && (
                      <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2 dark:border-slate-700">
                        {jobTitles.map((jt) => (
                          <Checkbox
                            key={jt.id}
                            label={localized(jt.name, locale)}
                            checked={jobTitleIds.includes(jt.id)}
                            disabled={readOnly}
                            onChange={(e) =>
                              mark(setJobTitleIds)(
                                e.target.checked
                                  ? [...jobTitleIds, jt.id]
                                  : jobTitleIds.filter((x) => x !== jt.id),
                              )
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('contracts.templates.sectionHeader')} />
            <CardBody>
              <RichTextSection
                value={header}
                onChange={mark(setHeader)}
                dir={dir}
                minHeightClass="min-h-20"
                onEditorFocus={setActiveEditor}
                disabled={readOnly}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('contracts.templates.sectionBody')} description={t('contracts.templates.bodyHint')} />
            <CardBody>
              <RichTextSection
                value={body}
                onChange={mark(setBody)}
                dir={dir}
                minHeightClass="min-h-96"
                onEditorFocus={setActiveEditor}
                disabled={readOnly}
              />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t('contracts.templates.sectionFooter')} />
            <CardBody>
              <RichTextSection
                value={footer}
                onChange={mark(setFooter)}
                dir={dir}
                minHeightClass="min-h-20"
                onEditorFocus={setActiveEditor}
                disabled={readOnly}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t('contracts.templates.signatures')} description={t('contracts.templates.signaturesHint')} />
            <CardBody>
              <ul className="space-y-2">
                {signatures.map((block, index) => (
                  <li key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <Input
                      placeholder={t('contracts.templates.signatureLabel')}
                      value={block.label}
                      disabled={readOnly}
                      onChange={(e) => {
                        const next = [...signatures];
                        next[index] = { ...block, label: e.target.value, key: slug(e.target.value) || block.key };
                        mark(setSignatures)(next);
                      }}
                    />
                    <Input
                      placeholder={t('contracts.templates.signatureName')}
                      value={block.name ?? ''}
                      disabled={readOnly}
                      onChange={(e) => {
                        const next = [...signatures];
                        next[index] = { ...block, name: e.target.value };
                        mark(setSignatures)(next);
                      }}
                    />
                    <Input
                      placeholder={t('contracts.templates.signatureTitle')}
                      value={block.title ?? ''}
                      disabled={readOnly}
                      onChange={(e) => {
                        const next = [...signatures];
                        next[index] = { ...block, title: e.target.value };
                        mark(setSignatures)(next);
                      }}
                    />
                    {!readOnly && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => mark(setSignatures)(signatures.filter((_, i) => i !== index))}
                      >
                        {t('common.remove')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {!readOnly && signatures.length < 10 && (
                <Button
                  className="mt-3"
                  size="sm"
                  variant="secondary"
                  onClick={() => mark(setSignatures)([...signatures, { key: `signer-${signatures.length + 1}`, label: '' }])}
                >
                  {t('contracts.templates.addSignature')}
                </Button>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-4">
          <VariableBrowser
            onInsert={(key) => {
              if (readOnly) return;
              if (activeEditor === null) {
                toast.info(t('contracts.templates.focusFirst'));
                return;
              }
              activeEditor.chain().focus().insertContent(`{{${key}}}`).run();
            }}
          />
          {existing !== undefined && (
            <Card>
              <CardHeader title={t('contracts.templates.versions')} description={t('contracts.templates.versionsHint')} />
              <CardBody>
                <ul className="space-y-1 text-sm">
                  {(versions ?? []).map((v) => (
                    <li key={v.id} className="flex items-center justify-between rounded px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      {v.id === existing.id ? (
                        <span className="font-medium">v{v.templateVersion} — {t('contracts.detail.thisVersion')}</span>
                      ) : (
                        <button
                          type="button"
                          className="text-brand-700 hover:underline dark:text-brand-300"
                          onClick={() => navigate(`/contracts/templates/${v.id}`)}
                        >
                          v{v.templateVersion}
                        </button>
                      )}
                      <TemplateStatusBadge status={v.status} />
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      <Dialog
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={t('contracts.templates.previewTitle')}
        size="lg"
      >
        <p className="mb-3 text-xs text-slate-400">{t('contracts.templates.previewSampleHint')}</p>
        {preview !== null && preview.issues.length > 0 && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <p className="font-medium">{t('contracts.create.issuesTitle')}</p>
            <ul className="mt-1 list-disc ps-5">
              {preview.issues.map((issue) =>
                isPaperSettingIssue(issue) ? (
                  <li key={issue.placeholder} data-company-issue={issue.placeholder}>
                    {t('contracts.create.companyIssue', {
                      label: (catalog ?? []).find((v) => v.key === issue.placeholder)?.label[locale] ?? issue.placeholder,
                    })}
                  </li>
                ) : (
                  <li key={issue.placeholder}>
                    <code dir="ltr">{issue.placeholder}</code> — {issue.reason}
                  </li>
                ),
              )}
            </ul>
          </div>
        )}
        {preview !== null && (
          <iframe
            title={t('contracts.templates.previewTitle')}
            sandbox=""
            srcDoc={preview.html}
            className="h-[70vh] w-full rounded border border-slate-200 bg-white dark:border-slate-700"
          />
        )}
      </Dialog>
    </PageContainer>
  );
};
