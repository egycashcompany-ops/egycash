// «الملفات» — Compliance and Risks' shelf of folders like HR's «مستندات
// المتقدمين» («شبه /applicant-documents من جهة الفولدرات»).
//
// The responsible person (`complianceFile.manage`) makes folders, names and renames them, puts a
// picture on each, says who in the company sees each, and files PDF, Word and Excel files of up to
// 20 MB inside — and sees who has opened each file, how many times, and when. Anyone else sees only
// the folders shared with them, and may open and download what is inside, nothing more.
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useT } from '../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Can, useCan } from '../../../platform/rbac/Can';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { Button } from '../../../shared/ui/Button';
import { PlusIcon } from '../../../shared/ui/icons';
import { ComplianceFolders } from '../components/ComplianceFolders';
import { FolderDialogs, useFolderDialogs } from '../components/FolderDialogs';

/** Remembered across visits: the shelf's search. `page` is derived and never kept. */
const REMEMBERED_FILTERS = ['q'] as const;

export const ComplianceFilesPage = (): JSX.Element => {
  const t = useT();
  // The search lives in the URL so the shelf is shareable and survives a reload, written with
  // `replace`: narrowing the shelf is a view of this screen, not a place to go Back to.
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    if (!('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };
  const search = sp.get('q') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const navigate = useNavigate();
  const can = useCan();
  const manager = can('complianceFile.manage');
  const dialogs = useFolderDialogs();

  return (
    <PageContainer>
      <PageHeader
        title={t('compliance.nav.files')}
        breadcrumbs={[
          { label: t('compliance.module.title'), to: '/' },
          { label: t('compliance.nav.files') },
        ]}
        actions={
          <Can permission="complianceFile.manage">
            <Button size="sm" leftIcon={<PlusIcon className="h-4 w-4" />} onClick={dialogs.create}>
              {t('compliance.files.newFolder')}
            </Button>
          </Can>
        }
      />

      <ComplianceFolders
        manager={manager}
        search={search}
        onSearch={(value) => patch({ q: value })}
        page={page}
        onPage={(next) => patch({ page: next <= 1 ? null : String(next) })}
        // A folder with a table opens on it; its files are behind the button above its drawing.
        onOpen={(folder) =>
          folder.table === null ? dialogs.show(folder) : navigate(`/compliance/files/${folder.id}`)
        }
        onFiles={dialogs.show}
        onEdit={dialogs.edit}
        onDelete={dialogs.remove}
      />

      <FolderDialogs dialogs={dialogs} manager={manager} />
    </PageContainer>
  );
};
