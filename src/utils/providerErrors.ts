/**
 * Turn raw provider/transport errors into short Vietnamese messages with a next step.
 * Kept dependency-free so the Host and tests can share it.
 */
export type ProviderErrorAction = 'openApiKeyPrompt' | 'diagnoseSetup' | 'useInpaintFallback';

export type ProviderErrorCode =
  | 'runware_external_blocked'
  | 'runware_insufficient_credits'
  | 'missing_or_invalid_key'
  | 'rate_limited'
  | 'local_server_offline'
  | 'timeout'
  | 'cancelled'
  | 'consent_denied'
  | 'offline_mode'
  | 'unknown';

export interface FriendlyProviderError {
  code: ProviderErrorCode;
  message: string;
  action?: ProviderErrorAction;
  actionLabel?: string;
  /** Original text, kept for logs and the details line; never contains secrets we added. */
  detail: string;
}

const RULES: Array<{ test: RegExp; build: () => Omit<FriendlyProviderError, 'detail'> }> = [
  {
    test: /thirdPartyInsufficientCredits|external inference tasks require a paid invoice|at least \$5 credit/i,
    build: () => ({
      code: 'runware_external_blocked',
      message: 'Runware chỉ chạy model FLUX.3 (Black Forest Labs) khi tài khoản đã nạp tiền. Bạn có thể sửa vùng đã khoanh bằng Inpaint (FLUX.1, chạy được với credit hiện có).',
      action: 'useInpaintFallback',
      actionLabel: 'Sửa bằng Inpaint'
    })
  },
  {
    test: /insufficientCredits|insufficient credits|requires a minimum balance/i,
    build: () => ({
      code: 'runware_insufficient_credits',
      message: 'Số dư Runware không đủ cho model này. Hãy nạp thêm credit hoặc chọn công cụ chạy local.'
    })
  },
  {
    test: /chưa cấu hình .*api key|missing api key|invalid api key|api key not valid|unauthori[sz]ed|\bHTTP 401\b|\bHTTP 403\b|API_KEY_INVALID/i,
    build: () => ({
      code: 'missing_or_invalid_key',
      message: 'Chưa có API key hoặc key không hợp lệ.',
      action: 'openApiKeyPrompt',
      actionLabel: 'Nhập API key'
    })
  },
  {
    test: /\bHTTP 429\b|rate.?limit|quota|RESOURCE_EXHAUSTED|too many requests/i,
    build: () => ({
      code: 'rate_limited',
      message: 'Đã vượt giới hạn gọi API (gói miễn phí). Đợi khoảng một phút rồi thử lại.'
    })
  },
  {
    test: /ECONNREFUSED|fetch failed|connect ECONN|127\.0\.0\.1:(8188|9090)|localhost:(8188|9090|11434)|server (is )?(offline|not running)|(ComfyUI|InvokeAI).{0,80}chưa sẵn sàng|Chưa có server local/i,
    build: () => ({
      code: 'local_server_offline',
      message: 'Không kết nối được server AI local (ComfyUI/InvokeAI/Ollama). Hãy bật server hoặc chạy kiểm tra cài đặt.',
      action: 'diagnoseSetup',
      actionLabel: 'Kiểm tra cài đặt'
    })
  },
  {
    test: /timed? ?out|timeout/i,
    build: () => ({
      code: 'timeout',
      message: 'Yêu cầu chạy quá lâu và đã dừng. Thử lại với ảnh nhỏ hơn hoặc kiểm tra mạng.'
    })
  },
  {
    test: /cancel(l)?ed|đã hủy/i,
    build: () => ({ code: 'cancelled', message: 'Đã hủy thao tác.' })
  },
  {
    test: /offline mode is enabled|chế độ offline/i,
    build: () => ({ code: 'offline_mode', message: 'Pixel Pilot đang bật chế độ offline nên không gửi ảnh lên cloud. Tắt offline trong Settings hoặc dùng công cụ local.' })
  },
  {
    test: /consent|not approved|không đồng ý gửi|declined/i,
    build: () => ({ code: 'consent_denied', message: 'Bạn chưa đồng ý gửi ảnh lên cloud nên thao tác không chạy.' })
  }
];

export function describeProviderError(raw: unknown): FriendlyProviderError {
  const detail = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : String(raw ?? '');
  for (const rule of RULES) {
    if (rule.test.test(detail)) return { ...rule.build(), detail };
  }
  return { code: 'unknown', message: detail || 'Không thể hoàn tất thao tác.', detail };
}
