export function confirmStl(files) {
  const count = files.filter(file=>/\.stl$/i.test(file.name)).length;
  if (!count) return true;
  return confirm('STLが'+count+'件含まれています。作品投稿にはglTFまたはGLBを推奨します。STLで続けますか？') &&
    confirm('STLは形状のみをGLBに変換して保存します。色や素材は引き継がれません。この内容で投稿するには「OK」を押してください。');
}
