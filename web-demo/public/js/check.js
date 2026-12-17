// Gemini looks at before and after and says, region by region, whether the request was met.
import { $, state, api, toast } from './core.js';

const VERDICT = { pass: ['ok', 'Đạt yêu cầu'], partial: ['warn', 'Đạt một phần'], fail: ['bad', 'Chưa đạt yêu cầu'] };
let rerun = null;
export const onRerun = fn => { rerun = fn; };

function line(className, text) {
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}

export async function checkResult() {
  const pending = state.pending;
  if (!pending || !pending.regionEdit) return;
  const box = $('check');
  const { before, regions, instruction, engine } = pending.regionEdit;
  box.hidden = false;
  box.className = 'check';
  box.replaceChildren(line('muted', 'Gemini đang đối chiếu kết quả với yêu cầu…'));
  try {
    const data = await api('/api/check', { before, after: pending.after, regions, instruction });
    if (state.pending !== pending) return; // applied or replaced meanwhile
    const [tone, title] = VERDICT[data.verdict];
    box.className = `check ${tone}`;
    box.replaceChildren(line('verdict', `${title} · Gemini kiểm tra`));
    for (const item of data.items) box.append(line('', `${item.done === null ? '–' : item.done ? '✓' : '✗'} Vùng ${item.id.slice(1)}: ${item.note}`));
    if (data.problem) box.append(line('', `Lưu ý: ${data.problem}`));
    if (data.suggestion && engine === 'flux') {
      box.append(line('muted', `Gợi ý: ${data.suggestion}`));
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn ghost';
      button.textContent = 'Chạy lại theo gợi ý (khoảng $0.004)';
      button.addEventListener('click', () => {
        if (state.busy) { toast('Đang xử lý, thử lại sau giây lát.'); return; }
        $('instruction').value = data.suggestion;
        rerun(regions.map(region => region.id));
      });
      box.append(button);
    }
  } catch (error) {
    if (state.pending === pending) box.replaceChildren(line('muted', `Chưa kiểm tra được: ${error.message}`));
  }
}
