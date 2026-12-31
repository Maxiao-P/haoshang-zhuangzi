export function chineseNumber(n: number) {
  const digit = '零一二三四五六七八九';
  if (n < 10) return digit[n];
  if (n >= 100) return String(n);
  return (n < 20 ? '' : digit[Math.floor(n / 10)]) + '十' + (n % 10 ? digit[n % 10] : '');
}
