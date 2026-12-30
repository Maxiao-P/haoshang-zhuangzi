import { ART } from '../assets/art/manifest';

export const CREATOR_NAME = '马小屁';
export const CREATOR_NOTE = '愿这间书房，陪妈妈从容读庄子、欢喜做分享。';

export function HomeColophon({ onOpenAbout }: { onOpenAbout?: () => void }) {
  return (
    <footer className="creator-colophon" aria-label="卷尾题签">
      <button
        type="button"
        className="creator-colophon-btn"
        onClick={onOpenAbout}
        title="查看关于这间书房"
      >
        <img className="creator-avatar" src={ART.creatorAvatar} alt={`${CREATOR_NAME}的头像`} />
        <span className="creator-colophon-text">
          此间书房 · <strong>{CREATOR_NAME}</strong> 谨制
        </span>
      </button>
    </footer>
  );
}

export function SettingsColophon({ version }: { version: string }) {
  return (
    <section className="creator-card" aria-label="关于这间书房">
      <img className="creator-avatar-lg" src={ART.creatorAvatar} alt={`${CREATOR_NAME}的头像`} />
      <div className="creator-card-body">
        <div className="creator-card-title">
          <strong>{CREATOR_NAME}</strong>
          <i className="seal">谨制</i>
          <small className="quiet">濠上 · 专属定制版 v{version}</small>
        </div>
        <p>{CREATOR_NOTE}</p>
      </div>
    </section>
  );
}
