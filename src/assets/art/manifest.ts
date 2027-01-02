/// <reference types="vite/client" />

import haoshangHero from './a01-haoshang-hero.png';
import bookDaodejing from './book-daodejing.webp';
import bookDaxue from './book-daxue.webp';
import bookZhongyong from './book-zhongyong.webp';
import bookLunyu from './book-lunyu.webp';
import bookMengzi from './book-mengzi.webp';
import bookShijing from './book-shijing.webp';
import bookShangshu from './book-shangshu.webp';
import bookLiji from './book-liji.webp';
import bookZhouyi from './book-zhouyi.webp';
import bookChunqiu from './book-chunqiu.webp';
import hallBanner from './a02-hall-banner.png';
import waitingBoat from './a03-waiting-boat.png';
import xiaoyao from './b01-xiaoyao.png';
import qiwu from './b02-qiwu.png';
import yangsheng from './b03-yangsheng.png';
import qiushui from './b04-qiushui.png';
import shanye from './b05-shanye.png';
import slidePaper from './d01-slide-paper.png';
import slideHills from './d02-slide-hills.png';
import slidePine from './d03-slide-pine.png';
import slideFish from './d04-slide-fish.png';
import emptyFish from './e01-empty-fish.png';
import emptyBasket from './e02-empty-basket.png';
import creatorAvatar from './creator-avatar.webp';

import c04Renjianshi from './c04-renjianshi.webp';
import c05Dechongfu from './c05-dechongfu.webp';
import c06Dazongshi from './c06-dazongshi.webp';
import c07Yingdiwang from './c07-yingdiwang.webp';
import c08Pianmu from './c08-pianmu.webp';
import c09Mati from './c09-mati.webp';
import c10Quqie from './c10-quqie.webp';
import c11Zaiyou from './c11-zaiyou.webp';
import c12Tiandi from './c12-tiandi.webp';
import c13Tiandao from './c13-tiandao.webp';
import c14Tianyun from './c14-tianyun.webp';
import c15Keyi from './c15-keyi.webp';
import c16Shanxing from './c16-shanxing.webp';
import c18Zhile from './c18-zhile.webp';
import c19Dasheng from './c19-dasheng.webp';
import c20Shanmu from './c20-shanmu.webp';
import c21Tianzifang from './c21-tianzifang.webp';
import c22Zhibeiyou from './c22-zhibeiyou.webp';
import c23Gengsangchu from './c23-gengsangchu.webp';
import c24Xuwugui from './c24-xuwugui.webp';
import c25Zeyang from './c25-zeyang.webp';
import c26Waiwu from './c26-waiwu.webp';
import c27Yuyan from './c27-yuyan.webp';
import c28Rangwang from './c28-rangwang.webp';
import c30Shuojian from './c30-shuojian.webp';
import c31Yufu from './c31-yufu.webp';
import c32Lieyukou from './c32-lieyukou.webp';
import c33Tianxia from './c33-tianxia.webp';

export const ART = {
  haoshangHero,
  bookDaodejing,
  bookDaxue,
  bookZhongyong,
  bookLunyu,
  bookMengzi,
  bookShijing,
  bookShangshu,
  bookLiji,
  bookZhouyi,
  bookChunqiu,
  hallBanner,
  waitingBoat,
  xiaoyao,
  qiwu,
  yangsheng,
  qiushui,
  shanye,
  slidePaper,
  slideHills,
  slidePine,
  slideFish,
  emptyFish,
  emptyBasket,
  creatorAvatar,
  renjianshi: c04Renjianshi,
  dechongfu: c05Dechongfu,
  dazongshi: c06Dazongshi,
  yingdiwang: c07Yingdiwang,
  pianmu: c08Pianmu,
  mati: c09Mati,
  quqie: c10Quqie,
  zaiyou: c11Zaiyou,
  tiandi: c12Tiandi,
  tiandao: c13Tiandao,
  tianyun: c14Tianyun,
  keyi: c15Keyi,
  shanxing: c16Shanxing,
  zhile: c18Zhile,
  dasheng: c19Dasheng,
  shanmu: c20Shanmu,
  tianzifang: c21Tianzifang,
  zhibeiyou: c22Zhibeiyou,
  gengsangchu: c23Gengsangchu,
  xuwugui: c24Xuwugui,
  zeyang: c25Zeyang,
  waiwu: c26Waiwu,
  yuyan: c27Yuyan,
  rangwang: c28Rangwang,
  shuojian: c30Shuojian,
  yufu: c31Yufu,
  lieyukou: c32Lieyukou,
  tianxia: c33Tianxia,
} as const;

export function bookArt(bookIdOrCoverKey?: string | null): string {
  switch (bookIdOrCoverKey?.replace(/^book_/, '')) {
    case 'zhuangzi':
      return ART.haoshangHero;
    case 'daodejing':
      return ART.bookDaodejing;
    case 'daxue':
      return ART.bookDaxue;
    case 'zhongyong':
      return ART.bookZhongyong;
    case 'lunyu':
      return ART.bookLunyu;
    case 'mengzi':
      return ART.bookMengzi;
    case 'shijing':
      return ART.bookShijing;
    case 'shangshu':
      return ART.bookShangshu;
    case 'liji':
      return ART.bookLiji;
    case 'zhouyi':
      return ART.bookZhouyi;
    case 'chunqiu':
      return ART.bookChunqiu;
    default:
      return ART.shanye;
  }
}

/** 全书三十三篇「一篇一画」专属映射，兼容 ch_01、篇序、简繁体篇名与拼音。 */
export function chapterArt(chapterId: string | number | null | undefined, bookId?: string): string {
  const prefix = /^(daodejing|daxue|zhongyong|lunyu|mengzi|shijing|shangshu|liji|zhouyi|chunqiu)_/.exec(String(chapterId))?.[1];
  if (prefix || (bookId && bookId !== 'zhuangzi' && !/^ch_\d+$/.test(String(chapterId))))
    return bookArt(prefix || bookId);
  const id = String(chapterId ?? '')
    .trim()
    .toLowerCase()
    .replace(/^(?:ch(?:apter)?[-_ ]?)?0*(\d+)$/, '$1');
  switch (id) {
    case '1':
    case '逍遥游':
    case '逍遙遊':
    case 'xiaoyao':
    case 'xiaoyaoyou':
      return ART.xiaoyao;
    case '2':
    case '齐物论':
    case '齊物論':
    case 'qiwu':
    case 'qiwulun':
      return ART.qiwu;
    case '3':
    case '养生主':
    case '養生主':
    case 'yangsheng':
    case 'yangshengzhu':
      return ART.yangsheng;
    case '4':
    case '人间世':
    case '人間世':
    case 'renjianshi':
      return ART.renjianshi;
    case '5':
    case '德充符':
    case 'dechongfu':
      return ART.dechongfu;
    case '6':
    case '大宗师':
    case '大宗師':
    case 'dazongshi':
      return ART.dazongshi;
    case '7':
    case '应帝王':
    case '應帝王':
    case 'yingdiwang':
      return ART.yingdiwang;
    case '8':
    case '骈拇':
    case '駢拇':
    case 'pianmu':
      return ART.pianmu;
    case '9':
    case '马蹄':
    case '馬蹄':
    case 'mati':
      return ART.mati;
    case '10':
    case '胠箧':
    case '胠篋':
    case 'quqie':
      return ART.quqie;
    case '11':
    case '在宥':
    case 'zaiyou':
      return ART.zaiyou;
    case '12':
    case '天地':
    case 'tiandi':
      return ART.tiandi;
    case '13':
    case '天道':
    case 'tiandao':
      return ART.tiandao;
    case '14':
    case '天运':
    case '天運':
    case 'tianyun':
      return ART.tianyun;
    case '15':
    case '刻意':
    case 'keyi':
      return ART.keyi;
    case '16':
    case '缮性':
    case '繕性':
    case 'shanxing':
      return ART.shanxing;
    case '17':
    case '秋水':
    case 'qiushui':
      return ART.qiushui;
    case '18':
    case '至乐':
    case '至樂':
    case 'zhile':
      return ART.zhile;
    case '19':
    case '达生':
    case '達生':
    case 'dasheng':
      return ART.dasheng;
    case '20':
    case '山木':
    case 'shanmu':
      return ART.shanmu;
    case '21':
    case '田子方':
    case 'tianzifang':
      return ART.tianzifang;
    case '22':
    case '知北游':
    case '知北遊':
    case 'zhibeiyou':
      return ART.zhibeiyou;
    case '23':
    case '庚桑楚':
    case 'gengsangchu':
      return ART.gengsangchu;
    case '24':
    case '徐无鬼':
    case '徐無鬼':
    case 'xuwugui':
      return ART.xuwugui;
    case '25':
    case '则阳':
    case '則陽':
    case 'zeyang':
      return ART.zeyang;
    case '26':
    case '外物':
    case 'waiwu':
      return ART.waiwu;
    case '27':
    case '寓言':
    case 'yuyan':
      return ART.yuyan;
    case '28':
    case '让王':
    case '讓王':
    case 'rangwang':
      return ART.rangwang;
    case '29':
    case '盗跖':
    case '盜跖':
    case 'daozhi':
      return ART.shanye;
    case '30':
    case '说剑':
    case '說劍':
    case 'shuojian':
      return ART.shuojian;
    case '31':
    case '渔父':
    case '漁父':
    case 'yufu':
      return ART.yufu;
    case '32':
    case '列御寇':
    case '列禦寇':
    case 'lieyukou':
      return ART.lieyukou;
    case '33':
    case '天下':
    case 'tianxia':
      return ART.tianxia;
    default:
      return ART.shanye;
  }
}

/** 接受主题名、ART 键或文件名。未指定时使用月白宣纸。 */
export function slideBgArt(bgTheme?: string | null): string {
  const theme = (bgTheme ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.(?:png|webp)$/, '')
    .replace(/^(?:d0[1-4][-_]?)?slide[-_ ]?/, '');
  switch (theme) {
    case 'distant_hills':
    case 'hills':
    case 'mountains':
    case '远岫':
    case '远岫留白':
      return ART.slideHills;
    case 'pine_branch':
    case 'pine':
    case '松枝':
    case '松枝入画':
      return ART.slidePine;
    case 'ink_fish':
    case 'fish':
    case '双鱼':
    case '水纹双鱼':
      return ART.slideFish;
    case 'paper_plain':
    case 'paper':
    case '月白宣纸':
    default:
      return ART.slidePaper;
  }
}
