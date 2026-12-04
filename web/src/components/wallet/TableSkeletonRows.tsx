export function TableSkeletonRows({ cols, rows = 5 }: { cols: number; rows?: number }) {
  return (
    <div className="w-full overflow-x-auto" aria-hidden="true">
      <table className="w-full border-collapse text-left text-[13px] [&_tbody_tr]:border-b [&_tbody_tr]:border-border/70 [&_tbody_tr:last-child]:border-b-0 [&_td]:px-4 [&_td]:py-3">
        <tbody>
          {Array.from({ length: rows }).map((_, rIdx) => (
            <tr key={`tbl-skel-${rIdx}`}>
              {Array.from({ length: cols }).map((__, cIdx) => (
                <td key={`cell-${cIdx}`}>
                  <span
                    className="block h-[13px] animate-pulse rounded bg-border"
                    style={{
                      width: cIdx === 0 ? 120 : cIdx === cols - 1 ? 82 : 70,
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

TableSkeletonRows.displayName = "TableSkeletonRows";
