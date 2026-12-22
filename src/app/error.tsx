"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { secureLogger } from "@/lib/secureLogging";
import Link from "next/link";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { useTranslation } from "@/lib/i18n/I18nProvider";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function Error({ error, reset }: ErrorPageProps) {
  const { t } = useTranslation();
  const pathname = usePathname();
  const loggedError = useRef<Error | null>(null);

  useEffect(() => {
    // One line per error, even if the effect re-runs (Strict Mode, path change).
    if (loggedError.current === error) return;
    loggedError.current = error;
    secureLogger.error("Route error boundary caught an error", {
      pathname,
      digest: error.digest,
      error,
    });
  }, [error, pathname]);

  return (
    <div className="min-h-screen">
      <Nav variant="breadcrumb" label={t("errorPage.root.breadcrumb")} />

      <main
        id="main-content"
        className="max-w-2xl mx-auto px-5 py-24 text-center"
      >
        <div className="eyebrow mb-3">{t("errorPage.root.eyebrow")}</div>
        <h1 className="text-3xl font-bold text-vx-text mb-3">
          {t("errorPage.root.title")}
        </h1>
        <p className="text-vx-muted text-sm mb-4">
          {t("errorPage.root.message")}
        </p>
        <p className="text-vx-muted text-xs font-mono break-all mb-8">
          {error.digest
            ? t("errorPage.root.reference", { digest: error.digest, path: pathname })
            : t("errorPage.root.referencePath", { path: pathname })}
        </p>

        <div className="flex items-center justify-center gap-4">
          <button
            type="button"
            onClick={reset}
            className="text-sm px-4 py-2 rounded-lg bg-vx-sage text-vx-ink font-semibold
                        hover:brightness-110 transition-all"
          >
            {t("common.tryAgain")}
          </button>
          <Link href="/" className="text-sm text-vx-sage hover:underline">
            {t("errorPage.root.back")}
          </Link>
        </div>
      </main>

      <Footer />
    </div>
  );
}
