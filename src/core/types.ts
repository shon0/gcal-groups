/** 左の欄のどの見出しの下にあるか。mine = マイカレンダー、other = 他のカレンダー */
export type Section = "mine" | "other";

/** 左の欄から読み取った 1 件のカレンダー（予定の中身は持たない） */
export interface SidebarCalendar {
  /** カレンダー ID（人のカレンダーならメールアドレス） */
  id: string;
  /** 画面に出ている名前 */
  name: string;
  section: Section;
  checked: boolean;
}

/** グループに入れた人。ID で見分け、名前は表示と「見つからなかった人」の文言に使う */
export interface Member {
  id: string;
  name: string;
}

export interface Group {
  id: string;
  name: string;
  members: Member[];
}

/** 左の欄に対して行う操作の計画 */
export interface TogglePlan {
  /** チェックを付けるカレンダーの ID */
  check: string[];
  /** チェックを外すカレンダーの ID */
  uncheck: string[];
  /** 左の欄に見つからなかったグループの人 */
  missing: Member[];
}
