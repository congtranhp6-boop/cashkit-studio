export interface BankOption {
  bin: string;
  shortName: string;
  name: string;
}

export const VIETNAM_BANKS: BankOption[] = [
  { bin: '970415', shortName: 'VietinBank', name: 'VietinBank (Ngân hàng Công Thương)' },
  { bin: '970422', shortName: 'MBBank', name: 'MB Bank (Quân Đội)' },
  { bin: '970436', shortName: 'Vietcombank', name: 'Vietcombank (VCB)' },
  { bin: '970407', shortName: 'Techcombank', name: 'Techcombank (TCB)' },
  { bin: '970416', shortName: 'ACB', name: 'ACB (Á Châu)' },
  { bin: '970418', shortName: 'BIDV', name: 'BIDV' },
  { bin: '970432', shortName: 'VPBank', name: 'VPBank' },
  { bin: '970423', shortName: 'TPBank', name: 'TPBank' },
  { bin: '970403', shortName: 'Sacombank', name: 'Sacombank' },
  { bin: '970441', shortName: 'VIB', name: 'VIB' },
  { bin: '970437', shortName: 'HDBank', name: 'HDBank' },
  { bin: '970426', shortName: 'MSB', name: 'MSB' },
  { bin: '970448', shortName: 'OCB', name: 'OCB' },
  { bin: '970454', shortName: 'BVBank', name: 'Timo / BVBank' },
];

export function getBankName(bin: string): string {
  return VIETNAM_BANKS.find((b) => b.bin === bin)?.shortName || bin || 'VietinBank';
}

export function formatVnd(amount: number | null | undefined): string {
  const n = Math.round(Number(amount || 0));
  return `${n.toLocaleString('vi-VN')}đ`;
}

export function formatDateTime(ts: number | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(ts: number | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}
