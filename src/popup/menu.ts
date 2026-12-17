/**
 * 「⋯」のメニューを、行の下と上のどちらに重ねて出すかを決める（画面と切り離した純粋な関数）。
 * メニューは一覧の上に重ねて出すので、下の行は動かない。その代わり、ポップアップの下端で切れないように向きを選ぶ。
 */
export interface MenuPlacementInput {
  /** 行の上端と下端（ポップアップの上端からの px） */
  rowTop: number;
  rowBottom: number;
  /** メニューの高さ */
  menuHeight: number;
  /** ポップアップの高さ（これより下は切れる） */
  viewportHeight: number;
  /** 行とメニューの重なり・すきま（px）。メニューは行の端から gap だけ内側に重ねて出す */
  overlap?: number;
}

export interface MenuPlacement {
  /** down = 行の下に出す、up = 行の上に出す */
  direction: "down" | "up";
  /** 上下どちらにも収まらないとき、ポップアップを下に伸ばす量（px）。収まれば 0 */
  extra: number;
}

export function placeMenu({ rowTop, rowBottom, menuHeight, viewportHeight, overlap = 4 }: MenuPlacementInput): MenuPlacement {
  const downBottom = rowBottom - overlap + menuHeight;
  if (downBottom <= viewportHeight) return { direction: "down", extra: 0 };
  const upTop = rowTop + overlap - menuHeight;
  if (upTop >= 0) return { direction: "up", extra: 0 };
  // どちらにも収まらない（グループが少なくポップアップが低い）: 下に出し、ポップアップを伸ばして収める
  return { direction: "down", extra: Math.ceil(downBottom - viewportHeight) };
}
