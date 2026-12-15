// Estado compartilhado de paginação: três estados para não confundir metadado inválido com fim dos dados.
import * as React from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ConnectorErrorState, LoadingState } from "@/components/states";

export type Continuation<Cursor extends string | number> =
  | { kind: "none" }
  | { kind: "available"; cursor: Cursor }
  | { kind: "invalid" };

export type Page<Row, Cursor extends string | number> = {
  rows: Row[];
  continuation: Continuation<Cursor>;
};

type PendingPageFallback<Row, Cursor extends string | number> = {
  direction: "forward" | "backward";
  targetCursor: Cursor | undefined;
  sourceCursor: Cursor | undefined;
  page: Page<Row, Cursor>;
  history: (Cursor | undefined)[];
};

type PagedListProps<Row, Cursor extends string | number> = {
  cacheKey: readonly unknown[];
  connectorLabel: string;
  supportsPagination: boolean;
  fetchPage: (cursor: Cursor | undefined) => Promise<Page<Row, Cursor>>;
  renderRows: (rows: Row[]) => React.ReactNode;
  empty: React.ReactNode;
};

export function PagedList<Row, Cursor extends string | number>(props: PagedListProps<Row, Cursor>) {
  return <PagedListState key={JSON.stringify(props.cacheKey)} {...props} />;
}

function PagedListState<Row, Cursor extends string | number>({
  cacheKey,
  connectorLabel,
  supportsPagination,
  fetchPage,
  renderRows,
  empty,
}: PagedListProps<Row, Cursor>) {
  const queryClient = useQueryClient();
  const [cursor, setCursor] = React.useState<Cursor | undefined>(undefined);
  const [history, setHistory] = React.useState<(Cursor | undefined)[]>([]);
  const [pendingPageFallback, setPendingPageFallback] = React.useState<PendingPageFallback<Row, Cursor> | undefined>(
    undefined,
  );

  const query = useQuery({
    queryKey: [...cacheKey, { cursor }] as const,
    queryFn: () => fetchPage(cursor),
    placeholderData: keepPreviousData,
    retry: 1,
    staleTime: 30_000,
  });

  const showingPendingPageFallback =
    query.isError &&
    query.data === undefined &&
    pendingPageFallback !== undefined &&
    pendingPageFallback.targetCursor === cursor;
  React.useEffect(() => {
    if (query.data !== undefined && !query.isPlaceholderData && pendingPageFallback?.targetCursor === cursor) {
      setPendingPageFallback(() => undefined);
    }
  }, [cursor, pendingPageFallback, query.data, query.isPlaceholderData]);
  const fallbackDirection = showingPendingPageFallback ? pendingPageFallback.direction : undefined;
  const visibleCursor = showingPendingPageFallback ? pendingPageFallback.sourceCursor : cursor;
  const visibleHistory = showingPendingPageFallback ? pendingPageFallback.history : history;
  const previousAvailable = visibleHistory.length > 0;
  const previousCursor = visibleHistory[visibleHistory.length - 1];
  const visiblePage = showingPendingPageFallback ? pendingPageFallback.page : query.data;
  const continuation = visiblePage?.continuation;
  const nextCursor = continuation?.kind === "available" ? continuation.cursor : undefined;
  const hasNext = continuation?.kind === "available";
  const continuationInvalid = continuation?.kind === "invalid";
  const datasetIsEmpty = !previousAvailable && continuation?.kind === "none" && visiblePage?.rows.length === 0;
  const laterOrContinuablePageIsEmpty = visiblePage?.rows.length === 0 && !datasetIsEmpty;
  const navBlocked = query.fetchStatus !== "idle" || query.isPlaceholderData;

  const loadMore = () => {
    if (!supportsPagination || nextCursor === undefined || !visiblePage || navBlocked) return;
    if (fallbackDirection === "forward") {
      void query.refetch();
      return;
    }
    setPendingPageFallback({
      direction: "forward",
      targetCursor: nextCursor,
      sourceCursor: visibleCursor,
      page: visiblePage,
      history: visibleHistory,
    });
    setHistory([...visibleHistory, visibleCursor]);
    setCursor(nextCursor);
  };

  const previousPage = () => {
    if (!previousAvailable || !visiblePage || navBlocked) return;
    if (fallbackDirection === "backward") {
      void query.refetch();
      return;
    }
    setPendingPageFallback({
      direction: "backward",
      targetCursor: previousCursor,
      sourceCursor: visibleCursor,
      page: visiblePage,
      history: visibleHistory,
    });
    setHistory(visibleHistory.slice(0, -1));
    setCursor(previousCursor);
  };

  const refresh = () => {
    const first = cursor === undefined;
    void queryClient.invalidateQueries({ queryKey: cacheKey, refetchType: "none" });
    setCursor(undefined);
    setHistory([]);
    setPendingPageFallback(undefined);
    if (first) void query.refetch();
  };

  if (query.isPending) return <LoadingState rows={4} />;
  if (!visiblePage) {
    return (
      <ConnectorErrorState
        error={query.error}
        connector={connectorLabel}
        className="rounded-xl border"
        action={
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {query.isError ? (
        <ConnectorErrorState
          error={query.error}
          connector={connectorLabel}
          className="rounded-xl border py-6"
          action={
            <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
              Tentar esta página de novo
            </Button>
          }
        />
      ) : null}
      {supportsPagination && continuationInvalid && !showingPendingPageFallback ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          Não foi possível preparar a próxima página.
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : null}

      {datasetIsEmpty ? (
        empty
      ) : laterOrContinuablePageIsEmpty ? (
        <p className="text-sm text-muted-foreground">Nenhum registro nesta página.</p>
      ) : (
        renderRows(visiblePage.rows)
      )}

      <div className="flex flex-wrap items-center gap-2">
        {supportsPagination && (previousAvailable || hasNext) ? (
          <nav aria-label="Páginas" className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={previousPage} disabled={!previousAvailable || navBlocked}>
              {query.isFetching
                ? "Carregando…"
                : fallbackDirection === "backward"
                  ? "Tentar a página anterior de novo"
                  : "Página anterior"}
            </Button>
            {hasNext ? (
              <Button variant="outline" size="sm" onClick={loadMore} disabled={navBlocked}>
                {query.isFetching ? "Carregando…" : fallbackDirection === "forward" ? "Tentar de novo" : "Próxima página"}
              </Button>
            ) : null}
          </nav>
        ) : null}
        <Button variant="ghost" size="sm" onClick={refresh} disabled={query.isFetching}>
          Atualizar
        </Button>
      </div>
    </div>
  );
}
