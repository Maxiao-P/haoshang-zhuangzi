import { useSettingsStore } from '../stores/useSettingsStore';
import { B, Modal, fail } from '../lib/ui';
const options = [
  ['font_size', '字号', { small: '小', standard: '标准', large: '大', xlarge: '特大' }],
  ['font_family', '字体', { serif: '宋体', sans: '黑体' }],
  ['theme', '纸张', { moon_white: '月白·秋水', warm_paper: '暖纸·南华', night_ink: '夜读·松烟' }],
  ['line_height', '行距', { standard: '标准', relaxed: '宽松' }],
] as const;
export function ReadingSettingsDrawer({ close }: { close: () => void }) {
  const { settings: s, updateSettings: update } = useSettingsStore();
  return (
    <Modal drawer title="阅读设置" close={close}>
      <p className="zhuangzi-original">子非鱼，安知鱼之乐？</p>
      {options.map(([k, label, values]) => (
        <section key={k}>
          <h3>{label}</h3>
          <div className="row">
            {Object.entries(values).map(([v, t]) => (
              <B
                key={v}
                kind={s[k] === v ? 'soft' : 'secondary'}
                aria-pressed={s[k] === v}
                onClick={() => update({ [k]: v }).catch(fail)}
              >
                {t}
              </B>
            ))}
          </div>
        </section>
      ))}
      <label>
        <input
          type="checkbox"
          checked={s.show_ruby}
          onChange={(e) => update({ show_ruby: e.target.checked }).catch(fail)}
        />
        生僻字轻注音
      </label>
      <div className="row">
        {['简体', '繁体'].map((t, i) => (
          <B
            key={t}
            kind={s.traditional === !!i ? 'soft' : 'secondary'}
            onClick={() => update({ traditional: !!i }).catch(fail)}
          >
            {t}
          </B>
        ))}
      </div>
    </Modal>
  );
}
