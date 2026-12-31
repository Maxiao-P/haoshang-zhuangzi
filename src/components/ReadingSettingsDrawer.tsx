import { Check } from 'lucide-react';
import { useSettingsStore } from '../stores/useSettingsStore';
import { B, Modal, fail } from '../lib/ui';

const options = [
  ['theme', '纸色', { warm_paper: '宣纸日间', moon_white: '月白护眼', night_ink: '墨夜' }],
  ['font_family', '字形', { serif: '宋体', sans: '黑体' }],
  ['font_size', '字号', { small: '小', standard: '适中', large: '偏大', xlarge: '特大' }],
  ['line_height', '行距', { standard: '标准', relaxed: '宽松' }],
] as const;

export function ReadingSettingsDrawer({ close }: { close: () => void }) {
  const { settings: s, updateSettings: update } = useSettingsStore();
  return (
    <Modal drawer title="阅读设置" close={close}>
      <div className="reading-sample">
        <p className="zhuangzi-original">
          {s.traditional ? '北冥有魚，其名為' : '北冥有鱼，其名为'}
          <ruby>
            {s.traditional ? '鯤' : '鲲'}
            {s.show_ruby && <rt>kūn</rt>}
          </ruby>
          。
        </p>
      </div>
      {options.map(([k, label, values]) => (
        <fieldset key={k} className="specimens">
          <legend>{label}</legend>
          <div className={'samples ' + k}>
            {Object.entries(values).map(([v, t]) => (
              <B
                key={v}
                aria-label={t}
                data-theme={k === 'theme' ? v : undefined}
                data-font-family={k === 'font_family' ? v : undefined}
                aria-pressed={s[k] === v}
                onClick={() => update({ [k]: v }).catch(fail)}
              >
                {k === 'theme' && (
                  <>
                    <span>秋水</span>
                    {s[k] === v && <Check aria-hidden size={17} />}
                  </>
                )}
                {k === 'font_family' && <span>文</span>}
                {t}
              </B>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="reading-toggles">
        {(
          [
            ['show_ruby', '生僻字轻注音'],
            ['traditional', '显示繁体字'],
          ] as const
        ).map(([k, label]) => (
          <B
            key={k}
            className="ink-switch"
            role="switch"
            aria-checked={s[k]}
            onClick={() => update({ [k]: !s[k] }).catch(fail)}
          >
            {label}
          </B>
        ))}
      </div>
    </Modal>
  );
}
