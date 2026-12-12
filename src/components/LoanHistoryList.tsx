import type { LoanHistoryRow } from "@/lib/loan-history";
import { effectiveStatus } from "@/lib/loan-status";
import { CONDITION_LABEL, isCondition } from "@/lib/conditions";
import { formatDateTimeWib, formatTanggalPendek, keyFromDbDate } from "@/lib/dates";
import { displayPhone } from "@/lib/phone";
import { StatusChip, ConditionChip } from "@/components/ui";

const VIA = { LINK: "lewat link WA", USER: "oleh peminjam", ADMIN: "oleh admin" } as const;

/** Daftar riwayat pinjam satu buku (khusus admin): siapa, kapan, sudah kembali atau belum. */
export function LoanHistoryList({ rows }: { rows: LoanHistoryRow[] }) {
  if (rows.length === 0) return <p className="muted small" style={{ margin: "6px 0 0" }}>Buku ini belum pernah dipinjam.</p>;
  return (
    <ul className="list" style={{ marginTop: 4 }}>
      {rows.map((l) => (
        <li key={l.id} data-testid="loan-history-row">
          <div className="row between">
            <div style={{ minWidth: 0 }}>
              <b>{l.user.name.trim() || displayPhone(l.user.phone)}</b>
              <span className="small muted">
                {" "}· {displayPhone(l.user.phone)}
                {!l.user.active && " · nonaktif"}
              </span>
            </div>
            <span className="row" style={{ gap: 4 }}>
              {isCondition(l.condition) && l.condition !== "BAIK" && <ConditionChip condition={l.condition} />}
              <StatusChip status={effectiveStatus(l)} />
            </span>
          </div>
          <div className="small muted">
            Dipinjam {formatDateTimeWib(l.borrowedAt)}
            {l.returnedAt
              ? ` · kembali ${formatDateTimeWib(l.returnedAt)}${l.returnedVia ? ` ${VIA[l.returnedVia]}` : ""}`
              : ` · tempo ${formatTanggalPendek(keyFromDbDate(l.dueDate))}`}
            {l.renewCount > 0 ? ` · diperpanjang ${l.renewCount}×` : ""}
            {l.returnedAt && isCondition(l.condition) ? ` · kondisi ${CONDITION_LABEL[l.condition]}` : ""}
          </div>
          {l.conditionNote && <div className="small" style={{ fontStyle: "italic" }}>“{l.conditionNote}”</div>}
        </li>
      ))}
    </ul>
  );
}
