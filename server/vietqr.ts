import crypto from 'node:crypto';

export interface BankInfo {
  bin: string;
  shortName: string;
  name: string;
}

export const VIETNAM_BANKS: BankInfo[] = [
  { bin: '970415', shortName: 'VietinBank', name: 'Ngân hàng Công Thương (VietinBank)' },
  { bin: '970422', shortName: 'MBBank', name: 'Ngân hàng Quân Đội (MB Bank)' },
  { bin: '970436', shortName: 'Vietcombank', name: 'Ngân hàng Ngoại Thương (VCB)' },
  { bin: '970407', shortName: 'Techcombank', name: 'Ngân hàng Kỹ Thương (TCB)' },
  { bin: '970416', shortName: 'ACB', name: 'Ngân hàng Á Châu (ACB)' },
  { bin: '970418', shortName: 'BIDV', name: 'Ngân hàng Đầu Tư & Phát Triển (BIDV)' },
  { bin: '970432', shortName: 'VPBank', name: 'Ngân hàng Việt Nam Thịnh Vượng (VPBank)' },
  { bin: '970423', shortName: 'TPBank', name: 'Ngân hàng Tiên Phong (TPBank)' },
  { bin: '970403', shortName: 'Sacombank', name: 'Ngân hàng Sài Gòn Thương Tín (Sacombank)' },
  { bin: '970441', shortName: 'VIB', name: 'Ngân hàng Quốc Tế (VIB)' },
  { bin: '970437', shortName: 'HDBank', name: 'Ngân hàng Phát Triển TP.HCM (HDBank)' },
  { bin: '970426', shortName: 'MSB', name: 'Ngân hàng Hàng Hải (MSB)' },
  { bin: '970448', shortName: 'OCB', name: 'Ngân hàng Phương Đông (OCB)' },
  { bin: '970454', shortName: 'BVBank', name: 'Ngân hàng Bản Việt (Timo / BVBank)' },
];

export function getBankByBin(bin: string): BankInfo {
  return (
    VIETNAM_BANKS.find((b) => b.bin === bin) || {
      bin: bin || '970415',
      shortName: 'VietinBank',
      name: 'Ngân hàng Công Thương (VietinBank)',
    }
  );
}

export function sanitizeTransferMemo(memo: string): string {
  return memo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, 50);
}

export interface VietQrParams {
  bankBin: string;
  accountNo: string;
  accountName?: string;
  amount?: number;
  memo?: string;
  template?: 'compact' | 'compact2' | 'qr_only' | 'print';
}

export function buildVietQrUrl(params: VietQrParams): string {
  const bankBin = (params.bankBin || '970415').replace(/[^0-9]/g, '') || '970415';
  const accountNo = (params.accountNo || '100889091429').replace(/[^a-zA-Z0-9]/g, '');
  const template = params.template || 'compact2';
  const qs = new URLSearchParams();
  if (params.amount && params.amount > 0) {
    qs.set('amount', String(Math.round(params.amount)));
  }
  if (params.memo) {
    qs.set('addInfo', sanitizeTransferMemo(params.memo));
  }
  if (params.accountName) {
    qs.set('accountName', sanitizeTransferMemo(params.accountName));
  }
  const query = qs.toString();
  return `https://img.vietqr.io/image/${bankBin}-${accountNo}-${template}.png${query ? `?${query}` : ''}`;
}

const ALPHANUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCode(prefix: string, length = 7): string {
  const bytes = crypto.randomBytes(length);
  let suffix = '';
  for (let i = 0; i < length; i++) {
    suffix += ALPHANUM[bytes[i] % ALPHANUM.length];
  }
  return `${prefix}${suffix}`;
}
