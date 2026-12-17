import { Button } from "../../../components/ui/Button";
import { IconAlert, IconCourses, IconDownload, IconPackage } from "../../../components/ui/Icons";
import { PaginatedCollection } from "../../../components/ui/Pagination";
/** Entitlement-protected student lesson-file downloads. */
import { useEffect, useRef, useState } from "react";
import { LearningApiError } from "../api/client";
import { lessonMaterialsApi } from "./api";
import { formatByteSize, resourceLabel, type MaterialResource } from "./types";
import { safeDownloadName } from "./downloads";

function downloadErrorMessage(code: string, lang: "ar" | "en"): string {
  if (code === "MATERIAL_NOT_FOUND")
    return lang === "ar"
      ? "الملف ده ما بقاش متاح. بنحدّث قائمة ملفات الدرس دلوقتي."
      : "This file is no longer available. Refreshing the lesson file list.";
  if (
    [
      "SUBSCRIPTION_EXPIRED",
      "SUBSCRIPTION_REQUIRED",
      "LESSON_NOT_FOUND",
      "ASSESSMENTS_REQUIRED",
      "FORBIDDEN",
      "UNAUTHENTICATED",
    ].includes(code)
  )
    return lang === "ar"
      ? "ما قدرناش نحمّل الملف عشان صلاحية الدخول مش متاحة. اتأكد من اشتراكك أو سجّل دخولك تاني."
      : "You can’t access this file. Check your subscription or sign in again.";
  return lang === "ar"
    ? "ما قدرناش نحمّل الملف دلوقتي. جرّب تاني."
    : "Could not download the file. Please retry.";
}

export function ResourcesPanel({
  lang,
  loading,
  errorCode,
  resources,
  onRetry,
  onAccessLost,
}: {
  lang: "ar" | "en";
  loading: boolean;
  errorCode: string | null;
  resources: MaterialResource[];
  onRetry: () => void;
  onAccessLost?: () => void;
}): JSX.Element {
  const downloadUrls = useRef(new Set<string>());
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    return () => {
      generation.current++;
      for (const url of downloadUrls.current) URL.revokeObjectURL(url);
      downloadUrls.current.clear();
    };
  }, [resources]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  async function download(resource: MaterialResource): Promise<void> {
    if (downloadingId !== null) return;
    const current = generation.current;
    setDownloadingId(resource.id);
    setDownloadError(null);
    let url: string | null = null;
    try {
      const result = await lessonMaterialsApi.downloadResource(resource.id);
      if (current !== generation.current) return;
      const blobUrl = URL.createObjectURL(result.blob);
      url = blobUrl;
      downloadUrls.current.add(blobUrl);
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = safeDownloadName(
        result.fileName || resource.fileName,
        `resource-${resource.id}`,
      );
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      // Revoke shortly after the click so the link is temporary, not permanent.
      window.setTimeout(() => {
        if (url !== null) {
          URL.revokeObjectURL(url);
          downloadUrls.current.delete(url);
        }
      }, 5000);
    } catch (err) {
      if (current !== generation.current) return;
      const code = err instanceof LearningApiError ? err.code : "UNKNOWN";
      setDownloadError(code);
      if (code === "MATERIAL_NOT_FOUND") onRetry();
      if (
        [
          "SUBSCRIPTION_EXPIRED",
          "SUBSCRIPTION_REQUIRED",
          "LESSON_NOT_FOUND",
          "ASSESSMENTS_REQUIRED",
          "FORBIDDEN",
          "UNAUTHENTICATED",
        ].includes(code)
      )
        onAccessLost?.();
    } finally {
      if (current === generation.current) setDownloadingId(null);
    }
  }

  return (
    <section
      aria-label={lang === "ar" ? "ملفات الدرس" : "Lesson files"}
      data-testid="resources-panel"
      className="mt-5 rounded-card border border-border bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-extrabold text-ink">
          <IconPackage size={18} className="text-primary-strong" />
          <span>{lang === "ar" ? "ملفات الدرس" : "Lesson files"}</span>
        </h3>
        {!loading && errorCode === null && resources.length > 0 ? (
          <span className="inline-flex min-w-[28px] items-center justify-center rounded-full border border-border bg-field px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-muted">
            {resources.length}
          </span>
        ) : null}
      </div>

      {loading ? (
        <div role="status" className="mt-3 flex flex-col gap-2">
          <span aria-hidden="true" className="fayq-skeleton block h-3 w-40 max-w-full rounded-full" />
          <p className="text-sm text-muted">
            {lang === "ar" ? "جاري تحميل الملفات…" : "Loading files…"}
          </p>
        </div>
      ) : null}

      {errorCode !== null && !loading ? (
        <div className="mt-3 flex flex-col gap-2.5 rounded-control border border-error-fg/60 bg-error-bg/70 p-3.5 text-error-fg">
          <p role="alert" className="flex items-start gap-2 text-sm font-semibold">
            <IconAlert size={16} className="mt-0.5 shrink-0" />
            <span>
              {lang === "ar"
                ? "تعذّر تحميل الملفات حاليًا. حاول مرة أخرى."
                : "Could not load files. Please retry."}
            </span>
          </p>
          <div>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              data-testid="resources-retry"
              onClick={onRetry}
              className="border-error-fg/60 text-error-fg hover:border-error-fg"
            >
              {lang === "ar" ? "إعادة المحاولة" : "Retry"}
            </Button>
          </div>
        </div>
      ) : null}

      {!loading && errorCode === null && resources.length === 0 ? (
        <p className="mt-3 rounded-control border border-dashed border-border bg-field/40 px-3.5 py-4 text-sm text-muted">
          {lang === "ar"
            ? "لا توجد ملفات مرفقة لهذا الدرس."
            : "No files attached to this lesson."}
        </p>
      ) : null}

      {resources.length > 0 ? (
        <PaginatedCollection
          as="ul"
          id="lesson-resources"
          className="mt-3 space-y-2.5"
        >
          {resources.map((resource) => (
            <li
              key={resource.id}
              data-testid="resource-row"
              className="flex flex-wrap items-center gap-3 rounded-control border border-border bg-field/60 px-3.5 py-3 transition-colors hover:border-border-strong"
            >
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control border border-border bg-surface text-primary-strong"
              >
                <IconCourses size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-bold text-ink">
                  {resourceLabel(resource, lang)}
                </span>
                <span
                  dir="ltr"
                  className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted tabular-nums"
                >
                  <span className="min-w-0 max-w-full truncate font-medium">{resource.fileName}</span>
                  <span className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-[11px] font-semibold">
                    {resource.mimeType}
                  </span>
                  <span className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-[11px] font-bold text-ink tabular-nums">
                    {formatByteSize(resource.byteSize, lang)}
                  </span>
                </span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                data-testid={`resource-download-${resource.id}`}
                disabled={downloadingId !== null}
                onClick={() => void download(resource)}
                className="shrink-0"
              >
                <IconDownload size={15} />
                <span>
                  {downloadingId === resource.id
                    ? lang === "ar"
                      ? "جاري التحميل…"
                      : "Downloading…"
                    : lang === "ar"
                      ? "تحميل"
                      : "Download"}
                </span>
              </Button>
            </li>
          ))}
        </PaginatedCollection>
      ) : null}

      {downloadError !== null ? (
        <p
          role="alert"
          data-testid="resource-download-error"
          className="mt-3 flex items-start gap-2 rounded-control border border-error-fg/60 bg-error-bg px-3.5 py-2.5 text-sm font-semibold text-error-fg"
        >
          <IconAlert size={16} className="mt-0.5 shrink-0" />
          <span>{downloadErrorMessage(downloadError, lang)}</span>
        </p>
      ) : null}
    </section>
  );
}
