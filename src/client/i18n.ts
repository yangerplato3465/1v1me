/**
 * UI text in each supported language. English is the source; the others follow LoL's own
 * localized terms where LoL has one (cast modes, summoner spells, CS, first blood).
 * The language is picked in Settings and applies from the start page on.
 */
import type { SummonerId, WinReason } from '../sim/defs';

export type Lang = 'en' | 'zh-TW' | 'ja' | 'ko';

export const LANGUAGES: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'ja', label: '日本語' },
  { value: 'ko', label: '한국어' },
];

export const isLang = (v: unknown): v is Lang => LANGUAGES.some((l) => l.value === v);

/** The browser's language if we have it, else English. */
export function detectLanguage(): Lang {
  if (typeof navigator === 'undefined') return 'en';
  for (const tag of navigator.languages ?? [navigator.language]) {
    const t = tag.toLowerCase();
    if (t.startsWith('zh')) return 'zh-TW';
    if (t.startsWith('ja')) return 'ja';
    if (t.startsWith('ko')) return 'ko';
    if (t.startsWith('en')) return 'en';
  }
  return 'en';
}

type Resource = 'mana' | 'energy' | 'flow';

export interface Messages {
  menu: {
    champion: string;
    duel: string; duelSub: string;
    create: string; createSub: string;
    roomCode: string; roomCodeLabel: string; join: string;
    practice: string; practiceSub: string;
    offline: string; offlineSub: string;
    settings: string;
    fullscreen: string; exitFullscreen: string;
    joinNeedsCode: string; connecting: string;
    noRoom: (code: string) => string;
    cantConnect: (url: string) => string;
  };
  roles: Record<string, string>;
  ranged: string; melee: string;
  settings: {
    title: string; language: string;
    castMode: string; perKey: string; useCastMode: string;
    summoners: string;
    cameraStart: string; cameraFree: string; cameraLocked: string;
    lockMode: string; perSide: string; fixed: string;
    autoAttack: string; autoAttackHint: string;
    attackMoveCursor: string; attackMoveHint: string;
    cameraHint: string;
    back: string; save: string;
  };
  castModes: Record<'quick' | 'quickIndicator' | 'normal', { label: string; hint: string }>;
  summonerBlurbs: Record<SummonerId, string>;
  resources: Record<Resource, string>;
  reach: {
    global: string;
    range: (n: number) => string;
    blink: (n: number) => string;
    shadow: (n: number) => string;
    radius: (n: number) => string;
    targeted: (n: number) => string;
    thrust: (n: number, tornado: number) => string;
    wall: (s: number) => string;
    dash: (n: number) => string;
    airborne: (n: number) => string;
    charge: (min: number, max: number) => string;
    blast: (range: number, radius: number) => string;
    artillery: (shots: string, range: number) => string;
    recastDash: (n: number) => string;
    guard: (n: number) => string;
    stomp: (n: number) => string;
    kick: (n: number, knock: number) => string;
  };
  hud: {
    goal: (cs: number) => string;
    skillPoints: (n: number) => string;
    rank: (n: number) => string;
    notLearned: string;
    shieldReady: string;
    dead: string; windup: string; backswing: string; ready: string;
    whirlwindReady: string;
    autoAttack: string;
    info: (fps: number, hz: number, locked: boolean) => string;
    score: (kills: number, deaths: number) => string;
    farm: (cs: number, max: number, enemy: number, gold: number) => string;
    you: string; enemy: string;
  };
  floats: { marked: string; ignite: string; exhaust: string; airborne: string; shield: string; level: string; cancel: string; stunned: string };
  status: {
    offline: string; disconnected: string; practice: string; duel: string;
    room: (id: string) => string; waiting: string;
    roundTrip: (rtt: string) => string; predictionOn: string; predictionOff: string;
    roomCode: (code: string) => string; share: string; waitingBanner: string;
  };
  end: {
    victory: string; defeat: string; backToMenu: string;
    reason: (victory: boolean, reason: WinReason, cs: number) => string;
    stats: (k: number, d: number, cs: number, enemyCs: number, gold: number) => string;
  };
  /** Champion select and the loading screen. */
  cs: {
    choose: string; blindPick: string;
    findingMatch: string; waitingFriend: string;
    matchFound: string;
    lockIn: string; lockedIn: string; picking: string; hidden: string;
    bot: string; search: string; all: string;
    cancel: string; loading: string; randomNote: string; opponent: string; chooseSpell: string;
  };
  /** Champion, ability and summoner spell names, keyed by their English name. */
  names: Record<string, string>;
}

const en: Messages = {
  menu: {
    champion: 'Champion',
    duel: 'Find a duel', duelSub: 'Online 1v1 — open two tabs to test',
    create: 'Create a room', createSub: 'Get a 4-digit code to share with a friend',
    roomCode: 'Room code', roomCodeLabel: '4-digit room code', join: 'Join',
    practice: 'Online practice', practiceSub: 'You vs the bot, on the server',
    offline: 'Offline practice', offlineSub: 'No server needed',
    settings: 'Settings',
    fullscreen: 'Full screen', exitFullscreen: 'Exit full screen',
    joinNeedsCode: 'Type the 4-digit room code your friend sees.',
    connecting: 'Connecting…',
    noRoom: (code) => `No open room with code ${code}. Check the number; the room may be full or closed.`,
    cantConnect: (url) => `Could not connect to ${url}. Is the server running (npm run dev)?`,
  },
  roles: { wayfinder: 'Ranged · poke', exiledblade: 'Melee · skirmisher', ascendant: 'Ranged · artillery mage', veiledfist: 'Melee · fighter', shadeblade: 'Melee · assassin' },
  ranged: 'Ranged', melee: 'Melee',
  settings: {
    title: 'Settings', language: 'Language',
    castMode: 'Cast mode', perKey: 'Per-key override', useCastMode: 'Use cast mode',
    summoners: 'Summoner spells',
    cameraStart: 'Camera at start', cameraFree: 'Free (Y to lock)', cameraLocked: 'Locked to champion',
    lockMode: 'Camera lock mode', perSide: 'Per-side offset', fixed: 'Fixed (centered)',
    autoAttack: 'Auto attack',
    autoAttackHint: 'When idle, attack enemies that come into range. S (stop) pauses it until your next order.',
    attackMoveCursor: 'Attack move on cursor',
    attackMoveHint: 'A + click targets the enemy nearest the cursor first, instead of nearest your champion. Hold ` to target champions only.',
    cameraHint: 'Per-side offset shows more of the enemy side when locked. Hold Space or F1 to follow your champion. Pan with the screen edges, arrow keys or by dragging with the middle mouse button.',
    back: 'Back', save: 'Save',
  },
  castModes: {
    quick: { label: 'Quick cast', hint: 'Casts at the cursor on key press. No indicator.' },
    quickIndicator: { label: 'Quick cast with indicator', hint: 'Hold to aim, release to cast.' },
    normal: { label: 'Normal cast', hint: 'Press to aim, left-click to cast.' },
  },
  summonerBlurbs: {
    flash: 'blink 400 toward the cursor',
    ignite: 'true damage over 5 s + 40% Grievous Wounds',
    exhaust: '40% slow, 35% less damage dealt for 3 s',
    heal: 'heal by level + 30% move speed for 1 s',
    barrier: 'shield by level for 2.5 s',
  },
  resources: { mana: 'mana', energy: 'energy', flow: 'Flow' },
  reach: {
    global: 'global',
    range: (n) => `${n} range`,
    blink: (n) => `${n} blink`,
    shadow: (n) => `${n} shadow · recast to swap`,
    radius: (n) => `${n} radius`,
    targeted: (n) => `${n} targeted · recast to swap`,
    thrust: (n, t) => `${n} thrust · 3rd: ${t} whirlwind`,
    wall: (s) => `blocks missiles ${s} s`,
    dash: (n) => `${n} dash through a target`,
    airborne: (n) => `${n} · needs an airborne enemy`,
    charge: (a, b) => `hold to charge ${a}→${b}, release to fire`,
    blast: (r, rad) => `${r} range · ${rad} blast after a delay`,
    artillery: (n, r) => `${n} shots · ${r} range · recast to fire`,
    recastDash: (n) => `${n} range · recast: dash to the mark`,
    guard: (n) => `dash ${n} to an ally (or self) · recast: omnivamp`,
    stomp: (n) => `${n} radius · recast: slow marked`,
    kick: (n, k) => `${n} range · kicks ${k} away`,
  },
  hud: {
    goal: (cs) => `Win: first blood · first turret · first to ${cs} CS`,
    skillPoints: (n) => `${n} skill point${n > 1 ? 's' : ''} to spend`,
    rank: (n) => `rank ${n}`,
    notLearned: 'not learned',
    shieldReady: 'shield ready',
    dead: 'dead',
    windup: 'WINDUP · moving now cancels the attack',
    backswing: 'BACKSWING · free to move (orb-walk)',
    ready: 'READY',
    whirlwindReady: 'WHIRLWIND READY',
    autoAttack: 'Auto attack',
    info: (fps, hz, locked) => `${fps} fps · sim ${hz} Hz · camera ${locked ? 'locked' : 'free'}`,
    score: (k, d) => `You ${k}  —  ${d} Enemy`,
    farm: (cs, max, enemy, gold) => `CS ${cs}/${max} (enemy ${enemy})  ·  ${gold} gold`,
    you: 'You', enemy: 'Enemy',
  },
  floats: { marked: 'marked', ignite: 'IGNITE', exhaust: 'EXHAUST', airborne: 'AIRBORNE', shield: 'SHIELD', level: 'LEVEL', cancel: 'cancel', stunned: 'STUNNED' },
  status: {
    offline: 'offline', disconnected: 'disconnected from server', practice: 'online practice', duel: 'online duel',
    room: (id) => `room ${id}`, waiting: 'waiting for opponent…',
    roundTrip: (rtt) => `round trip ${rtt}`, predictionOn: 'prediction on', predictionOff: 'prediction off',
    roomCode: (code) => `Room code  ${code}`,
    share: 'Share it with a friend: they pick "Join" on the start page and type it in.',
    waitingBanner: 'Waiting for an opponent…',
  },
  end: {
    victory: 'Victory', defeat: 'Defeat', backToMenu: 'Back to menu',
    reason: (v, r, cs) =>
      r === 'firstBlood'
        ? v ? 'First blood: the enemy champion died first.' : 'First blood: you died first.'
        : r === 'firstTurret'
          ? v ? 'First turret: you destroyed the enemy turret.' : 'First turret: your turret fell first.'
          : r === 'forfeit'
            ? v ? 'Forfeit: your opponent left the match.' : 'Forfeit: you left the match.'
          : v ? `First to ${cs} CS: you got there first.` : `First to ${cs} CS: the enemy got there first.`,
    stats: (k, d, cs, e, g) => `K/D ${k}/${d} · CS ${cs} (enemy ${e}) · ${g} gold`,
  },
  cs: {
    choose: 'CHOOSE YOUR CHAMPION!', blindPick: 'BLIND PICK',
    findingMatch: 'FINDING MATCH', waitingFriend: 'WAITING FOR YOUR FRIEND',
    matchFound: 'MATCH FOUND!',
    lockIn: 'LOCK IN', lockedIn: 'LOCKED IN', picking: 'Picking…', hidden: 'Hidden until the game loads',
    bot: 'Bot', search: 'Search', all: 'All',
    cancel: 'Cancel', loading: 'LOADING', opponent: 'Practice opponent', randomNote: 'When time runs out, your selection locks in — or a random champion if you have none.',
    chooseSpell: 'Choose a summoner spell',
  },
  names: {},
};

const zhTW: Messages = {
  menu: {
    champion: '英雄',
    duel: '尋找對決', duelSub: '線上 1v1 — 開兩個分頁即可測試',
    create: '建立房間', createSub: '取得 4 位數代碼分享給朋友',
    roomCode: '房間代碼', roomCodeLabel: '4 位數房間代碼', join: '加入',
    practice: '線上練習', practiceSub: '在伺服器上與電腦對戰',
    offline: '離線練習', offlineSub: '不需要伺服器',
    settings: '設定',
    fullscreen: '全螢幕', exitFullscreen: '離開全螢幕',
    joinNeedsCode: '請輸入朋友畫面上的 4 位數房間代碼。',
    connecting: '連線中…',
    noRoom: (code) => `找不到代碼為 ${code} 的房間。請確認號碼；房間可能已滿或已關閉。`,
    cantConnect: (url) => `無法連線到 ${url}。伺服器有在執行嗎（npm run dev）？`,
  },
  roles: { wayfinder: '遠程 · 消耗', exiledblade: '近戰 · 遊擊', ascendant: '遠程 · 砲台法師', veiledfist: '近戰 · 鬥士', shadeblade: '近戰 · 刺客' },
  ranged: '遠程', melee: '近戰',
  settings: {
    title: '設定', language: '語言',
    castMode: '施放模式', perKey: '個別按鍵設定', useCastMode: '使用施放模式',
    summoners: '召喚師技能',
    cameraStart: '開場鏡頭', cameraFree: '自由（Y 鎖定）', cameraLocked: '鎖定英雄',
    lockMode: '鏡頭鎖定模式', perSide: '依陣營偏移', fixed: '固定（置中）',
    autoAttack: '自動攻擊',
    autoAttackHint: '閒置時自動攻擊進入範圍的敵人。按 S（停止）會暫停，直到下一個指令。',
    attackMoveCursor: '以游標為準的攻擊移動',
    attackMoveHint: 'A + 點擊會優先攻擊最靠近游標的敵人，而不是最靠近英雄的敵人。按住 ` 只鎖定英雄。',
    cameraHint: '依陣營偏移在鎖定時能看到更多敵方區域。按住空白鍵或 F1 跟隨英雄。用螢幕邊緣、方向鍵或滑鼠中鍵拖曳移動鏡頭。',
    back: '返回', save: '儲存',
  },
  castModes: {
    quick: { label: '快速施放', hint: '按下按鍵即朝游標施放，不顯示範圍。' },
    quickIndicator: { label: '快速施放（顯示範圍）', hint: '按住瞄準，放開施放。' },
    normal: { label: '一般施放', hint: '按下瞄準，左鍵施放。' },
  },
  summonerBlurbs: {
    flash: '朝游標方向瞬移 400',
    ignite: '5 秒內造成真實傷害，並施加 40% 重傷',
    exhaust: '3 秒內緩速 40%，造成的傷害減少 35%',
    heal: '依等級回復生命，並提高 30% 跑速 1 秒',
    barrier: '依等級獲得護盾，持續 2.5 秒',
  },
  resources: { mana: '魔力', energy: '能量', flow: '劍意' },
  reach: {
    global: '全圖',
    range: (n) => `射程 ${n}`,
    blink: (n) => `瞬移 ${n}`,
    shadow: (n) => `影子 ${n} · 再次施放可交換位置`,
    radius: (n) => `半徑 ${n}`,
    targeted: (n) => `指定目標 ${n} · 再次施放可交換位置`,
    thrust: (n, t) => `突刺 ${n} · 第三段：旋風 ${t}`,
    wall: (s) => `阻擋飛行物 ${s} 秒`,
    dash: (n) => `穿過目標衝刺 ${n}`,
    airborne: (n) => `${n} · 需要被擊飛的敵人`,
    charge: (a, b) => `按住蓄力 ${a}→${b}，放開發射`,
    blast: (r, rad) => `射程 ${r} · 延遲後爆炸 半徑 ${rad}`,
    artillery: (n, r) => `${n} 發 · 射程 ${r} · 再次施放發射`,
    recastDash: (n) => `射程 ${n} · 再次施放：衝向標記`,
    guard: (n) => `衝向 ${n} 內的友軍（或自身） · 再次施放：全能吸血`,
    stomp: (n) => `半徑 ${n} · 再次施放：緩速被標記者`,
    kick: (n, k) => `射程 ${n} · 踢飛 ${k}`,
  },
  hud: {
    goal: (cs) => `勝利條件：首殺 · 首座防禦塔 · 率先 ${cs} 補刀`,
    skillPoints: (n) => `${n} 點技能點可用`,
    rank: (n) => `等級 ${n}`,
    notLearned: '尚未學習',
    shieldReady: '護盾就緒',
    dead: '陣亡',
    windup: '前搖 · 現在移動會取消攻擊',
    backswing: '後搖 · 可以移動（走 A）',
    ready: '就緒',
    whirlwindReady: '旋風就緒',
    autoAttack: '普通攻擊',
    info: (fps, hz, locked) => `${fps} fps · 模擬 ${hz} Hz · 鏡頭${locked ? '鎖定' : '自由'}`,
    score: (k, d) => `我方 ${k}  —  ${d} 敵方`,
    farm: (cs, max, enemy, gold) => `補刀 ${cs}/${max}（敵方 ${enemy}）  ·  ${gold} 金幣`,
    you: '你', enemy: '敵人',
  },
  floats: { marked: '標記', ignite: '點燃', exhaust: '虛弱', airborne: '擊飛', shield: '護盾', level: '等級', cancel: '取消', stunned: '暈眩' },
  status: {
    offline: '離線', disconnected: '已與伺服器斷線', practice: '線上練習', duel: '線上對決',
    room: (id) => `房間 ${id}`, waiting: '等待對手中…',
    roundTrip: (rtt) => `延遲 ${rtt}`, predictionOn: '預測開啟', predictionOff: '預測關閉',
    roomCode: (code) => `房間代碼  ${code}`,
    share: '分享給朋友：在開始畫面選擇「加入」並輸入代碼。',
    waitingBanner: '等待對手中…',
  },
  end: {
    victory: '勝利', defeat: '失敗', backToMenu: '返回選單',
    reason: (v, r, cs) =>
      r === 'firstBlood'
        ? v ? '首殺：敵方英雄先陣亡。' : '首殺：你先陣亡了。'
        : r === 'firstTurret'
          ? v ? '首座防禦塔：你摧毀了敵方防禦塔。' : '首座防禦塔：你的防禦塔先被摧毀。'
          : r === 'forfeit'
            ? v ? '投降：對手離開了對戰。' : '投降：你離開了對戰。'
          : v ? `率先 ${cs} 補刀：你先達成了。` : `率先 ${cs} 補刀：敵方先達成了。`,
    stats: (k, d, cs, e, g) => `K/D ${k}/${d} · 補刀 ${cs}（敵方 ${e}） · ${g} 金幣`,
  },
  cs: {
    choose: '選擇你的英雄！', blindPick: '盲選模式',
    findingMatch: '正在尋找對戰', waitingFriend: '等待朋友加入',
    matchFound: '已找到對戰！',
    lockIn: '鎖定', lockedIn: '已鎖定', picking: '選擇中…', hidden: '遊戲載入時揭曉',
    bot: '電腦', search: '搜尋', all: '全部',
    cancel: '取消', loading: '載入中', opponent: '練習對手', randomNote: '時間到時會鎖定你選中的英雄；若尚未選擇則隨機分配。',
    chooseSpell: '選擇召喚師技能',
  },
  names: {
    Wayfinder: '尋路者', 'Exiled Blade': '流放之刃', Shadeblade: '影刃',
    'Spell Momentum': '法術動能', 'Arcane Bolt': '奧術飛彈', 'Rune Orb': '符文寶珠', 'Phase Step': '相位步', 'Skyline Barrage': '天際彈幕',
    'Prey on the Weak': '弱肉強食', 'Night Star': '夜星', 'Echo Shadow': '回聲之影', 'Umbral Slash': '冥影斬', 'Final Mark': '終結印記',
    "Wanderer's Resolve": '浪人之心', 'Gale Thrust': '疾風突刺', 'Squall Wall': '狂風之牆', 'Drifting Cut': '流風斬', 'Final Gale': '終焉之風', 'Arcane Ascendant': '奧術飛昇者', 'Veiled Fist': '蒙眼拳師', 'Momentum': '連擊', 'Echo Strike': '回音擊', 'Guardian Leap': '守護之躍', 'Thunder Stomp': '雷霆踏', 'Serpent Kick': '蛟龍踢', 'Mana Torrent': '法力湧泉', 'Arc Lance': '奧術長槍', 'Eye of Ruin': '毀滅之眼', 'Static Orb': '靜電寶珠', 'Rite of Ascension': '飛昇儀式',
    Flash: '閃現', Ignite: '點燃', Exhaust: '虛弱', Heal: '治癒術', Barrier: '光盾',
  },
};

const ja: Messages = {
  menu: {
    champion: 'チャンピオン',
    duel: 'デュエルを探す', duelSub: 'オンライン 1v1 — タブを2つ開いてテスト',
    create: 'ルームを作成', createSub: '4桁のコードを友達に共有',
    roomCode: 'ルームコード', roomCodeLabel: '4桁のルームコード', join: '参加',
    practice: 'オンライン練習', practiceSub: 'サーバー上でボットと対戦',
    offline: 'オフライン練習', offlineSub: 'サーバー不要',
    settings: '設定',
    fullscreen: '全画面', exitFullscreen: '全画面を終了',
    joinNeedsCode: '友達の画面に表示されている4桁のルームコードを入力してください。',
    connecting: '接続中…',
    noRoom: (code) => `コード ${code} の空きルームがありません。番号を確認してください。満員か閉じられた可能性があります。`,
    cantConnect: (url) => `${url} に接続できません。サーバーは起動していますか（npm run dev）？`,
  },
  roles: { wayfinder: '遠距離 · ポーク', exiledblade: '近接 · スカーミッシャー', ascendant: '遠距離 · 砲台メイジ', veiledfist: '近接 · ファイター', shadeblade: '近接 · アサシン' },
  ranged: '遠距離', melee: '近接',
  settings: {
    title: '設定', language: '言語',
    castMode: 'キャストモード', perKey: 'キーごとの設定', useCastMode: 'キャストモードに従う',
    summoners: 'サモナースペル',
    cameraStart: '開始時のカメラ', cameraFree: 'フリー（Y でロック）', cameraLocked: 'チャンピオンにロック',
    lockMode: 'カメラロックモード', perSide: '陣営オフセット', fixed: '固定（中央）',
    autoAttack: '自動攻撃',
    autoAttackHint: '待機中、射程内に入った敵を攻撃します。S（停止）で次の指示まで止まります。',
    attackMoveCursor: 'カーソル基準のアタックムーブ',
    attackMoveHint: 'A + クリックで、チャンピオンではなくカーソルに最も近い敵を優先します。` を押し続けるとチャンピオンのみを狙います。',
    cameraHint: '陣営オフセットはロック時に敵側をより広く表示します。Space か F1 長押しでチャンピオンを追従。画面端、矢印キー、マウス中ボタンのドラッグでカメラを移動。',
    back: '戻る', save: '保存',
  },
  castModes: {
    quick: { label: 'クイックキャスト', hint: 'キーを押すとカーソル位置に即発動。範囲表示なし。' },
    quickIndicator: { label: 'インジケーター付きクイックキャスト', hint: '押し続けて狙い、離して発動。' },
    normal: { label: '通常キャスト', hint: 'キーで狙い、左クリックで発動。' },
  },
  summonerBlurbs: {
    flash: 'カーソル方向に 400 ブリンク',
    ignite: '5秒間の確定ダメージ + 40% 重傷',
    exhaust: '3秒間 40% スロウ、与ダメージ 35% 低下',
    heal: 'レベルに応じて回復 + 1秒間移動速度 30%',
    barrier: 'レベルに応じたシールドを 2.5 秒',
  },
  resources: { mana: 'マナ', energy: '気', flow: 'フロー' },
  reach: {
    global: 'グローバル',
    range: (n) => `射程 ${n}`,
    blink: (n) => `ブリンク ${n}`,
    shadow: (n) => `影 ${n} · 再発動で入れ替え`,
    radius: (n) => `半径 ${n}`,
    targeted: (n) => `対象指定 ${n} · 再発動で入れ替え`,
    thrust: (n, t) => `突き ${n} · 3回目：竜巻 ${t}`,
    wall: (s) => `飛翔物を ${s} 秒防ぐ`,
    dash: (n) => `対象を貫いてダッシュ ${n}`,
    airborne: (n) => `${n} · 打ち上げ中の敵が必要`,
    charge: (a, b) => `長押しでチャージ ${a}→${b}、離して発射`,
    blast: (r, rad) => `射程 ${r} · 遅れて爆発 半径 ${rad}`,
    artillery: (n, r) => `${n} 発 · 射程 ${r} · 再発動で発射`,
    recastDash: (n) => `射程 ${n} · 再発動：マークへ突進`,
    guard: (n) => `${n} 内の味方（または自分）へ突進 · 再発動：オムニヴァンプ`,
    stomp: (n) => `半径 ${n} · 再発動：マークした敵にスロウ`,
    kick: (n, k) => `射程 ${n} · ${k} 蹴り飛ばす`,
  },
  hud: {
    goal: (cs) => `勝利条件：ファーストブラッド · 最初のタワー · 先に ${cs} CS`,
    skillPoints: (n) => `スキルポイント ${n}`,
    rank: (n) => `ランク ${n}`,
    notLearned: '未習得',
    shieldReady: 'シールド準備完了',
    dead: '死亡',
    windup: 'ワインドアップ · 今動くと攻撃がキャンセル',
    backswing: 'バックスイング · 移動可能（オーブウォーク）',
    ready: '準備完了',
    whirlwindReady: '竜巻 準備完了',
    autoAttack: '通常攻撃',
    info: (fps, hz, locked) => `${fps} fps · シム ${hz} Hz · カメラ${locked ? 'ロック' : 'フリー'}`,
    score: (k, d) => `味方 ${k}  —  ${d} 敵`,
    farm: (cs, max, enemy, gold) => `CS ${cs}/${max}（敵 ${enemy}）  ·  ${gold} ゴールド`,
    you: 'あなた', enemy: '敵',
  },
  floats: { marked: 'マーク', ignite: 'イグナイト', exhaust: 'イグゾースト', airborne: '打ち上げ', shield: 'シールド', level: 'レベル', cancel: 'キャンセル', stunned: 'スタン' },
  status: {
    offline: 'オフライン', disconnected: 'サーバーから切断されました', practice: 'オンライン練習', duel: 'オンラインデュエル',
    room: (id) => `ルーム ${id}`, waiting: '対戦相手を待っています…',
    roundTrip: (rtt) => `往復 ${rtt}`, predictionOn: '予測オン', predictionOff: '予測オフ',
    roomCode: (code) => `ルームコード  ${code}`,
    share: '友達に共有：スタート画面で「参加」を選んで入力してもらいます。',
    waitingBanner: '対戦相手を待っています…',
  },
  end: {
    victory: '勝利', defeat: '敗北', backToMenu: 'メニューに戻る',
    reason: (v, r, cs) =>
      r === 'firstBlood'
        ? v ? 'ファーストブラッド：敵チャンピオンが先に倒れました。' : 'ファーストブラッド：あなたが先に倒れました。'
        : r === 'firstTurret'
          ? v ? '最初のタワー：敵のタワーを破壊しました。' : '最初のタワー：味方のタワーが先に倒れました。'
          : r === 'forfeit'
            ? v ? '降参：相手が試合から退出しました。' : '降参：あなたが試合から退出しました。'
          : v ? `先に ${cs} CS：あなたが先に達成しました。` : `先に ${cs} CS：敵が先に達成しました。`,
    stats: (k, d, cs, e, g) => `K/D ${k}/${d} · CS ${cs}（敵 ${e}） · ${g} ゴールド`,
  },
  cs: {
    choose: 'チャンピオンを選択してください！', blindPick: 'ブラインドピック',
    findingMatch: 'マッチを検索中', waitingFriend: '友達を待っています',
    matchFound: 'マッチが見つかりました！',
    lockIn: '決定', lockedIn: '決定済み', picking: '選択中…', hidden: 'ロード画面で公開',
    bot: 'ボット', search: '検索', all: 'すべて',
    cancel: 'キャンセル', loading: 'ロード中', opponent: '練習相手', randomNote: '時間切れになると選択中のチャンピオンで決定します。未選択ならランダムです。',
    chooseSpell: 'サモナースペルを選択',
  },
  names: {
    Wayfinder: 'ウェイファインダー', 'Exiled Blade': '追放の剣', Shadeblade: 'シェイドブレード',
    'Spell Momentum': '魔力の勢い', 'Arcane Bolt': '秘術の矢', 'Rune Orb': 'ルーンオーブ', 'Phase Step': 'フェイズステップ', 'Skyline Barrage': 'スカイライン・バラージ',
    'Prey on the Weak': '弱者狩り', 'Night Star': '夜星', 'Echo Shadow': '残響の影', 'Umbral Slash': '冥影斬', 'Final Mark': '終焉の刻印',
    "Wanderer's Resolve": '流浪者の決意', 'Gale Thrust': '疾風突き', 'Squall Wall': '突風の壁', 'Drifting Cut': '流れ斬り', 'Final Gale': '終の烈風', 'Arcane Ascendant': '秘術の昇華者', 'Veiled Fist': '覆面の拳士', 'Momentum': '連撃', 'Echo Strike': '残響撃', 'Guardian Leap': '守護の跳躍', 'Thunder Stomp': '雷踏', 'Serpent Kick': '蛟龍蹴', 'Mana Torrent': 'マナの奔流', 'Arc Lance': 'アークランス', 'Eye of Ruin': '破滅の眼', 'Static Orb': 'スタティックオーブ', 'Rite of Ascension': '昇華の儀',
    Flash: 'フラッシュ', Ignite: 'イグナイト', Exhaust: 'イグゾースト', Heal: 'ヒール', Barrier: 'バリア',
  },
};

const ko: Messages = {
  menu: {
    champion: '챔피언',
    duel: '대결 찾기', duelSub: '온라인 1v1 — 탭 두 개로 테스트',
    create: '방 만들기', createSub: '친구에게 공유할 4자리 코드 받기',
    roomCode: '방 코드', roomCodeLabel: '4자리 방 코드', join: '참가',
    practice: '온라인 연습', practiceSub: '서버에서 봇과 대전',
    offline: '오프라인 연습', offlineSub: '서버 필요 없음',
    settings: '설정',
    fullscreen: '전체 화면', exitFullscreen: '전체 화면 종료',
    joinNeedsCode: '친구 화면에 보이는 4자리 방 코드를 입력하세요.',
    connecting: '연결 중…',
    noRoom: (code) => `코드 ${code}인 열린 방이 없습니다. 번호를 확인하세요. 방이 가득 찼거나 닫혔을 수 있습니다.`,
    cantConnect: (url) => `${url}에 연결할 수 없습니다. 서버가 실행 중인가요(npm run dev)?`,
  },
  roles: { wayfinder: '원거리 · 견제', exiledblade: '근접 · 전투형', ascendant: '원거리 · 포격 마법사', veiledfist: '근접 · 전사', shadeblade: '근접 · 암살자' },
  ranged: '원거리', melee: '근접',
  settings: {
    title: '설정', language: '언어',
    castMode: '시전 방식', perKey: '키별 설정', useCastMode: '시전 방식 따르기',
    summoners: '소환사 주문',
    cameraStart: '시작 시 카메라', cameraFree: '자유 (Y로 고정)', cameraLocked: '챔피언에 고정',
    lockMode: '카메라 고정 방식', perSide: '진영별 오프셋', fixed: '고정 (중앙)',
    autoAttack: '자동 공격',
    autoAttackHint: '가만히 있을 때 사거리에 들어온 적을 공격합니다. S(정지)를 누르면 다음 명령까지 멈춥니다.',
    attackMoveCursor: '커서 기준 공격 이동',
    attackMoveHint: 'A + 클릭 시 챔피언이 아닌 커서에 가장 가까운 적을 먼저 공격합니다. `를 누르고 있으면 챔피언만 대상으로 합니다.',
    cameraHint: '진영별 오프셋은 고정 시 적 진영을 더 보여 줍니다. Space 또는 F1을 누르고 있으면 챔피언을 따라갑니다. 화면 가장자리, 방향키, 마우스 가운데 버튼 드래그로 카메라를 움직입니다.',
    back: '뒤로', save: '저장',
  },
  castModes: {
    quick: { label: '빠른 시전', hint: '키를 누르면 커서 위치에 바로 시전. 범위 표시 없음.' },
    quickIndicator: { label: '범위 표시와 함께 빠른 시전', hint: '누르고 조준, 떼면 시전.' },
    normal: { label: '일반 시전', hint: '키로 조준, 좌클릭으로 시전.' },
  },
  summonerBlurbs: {
    flash: '커서 방향으로 400 순간이동',
    ignite: '5초 동안 고정 피해 + 40% 고통스러운 상처',
    exhaust: '3초 동안 40% 둔화, 가하는 피해 35% 감소',
    heal: '레벨에 따라 회복 + 1초 동안 이동 속도 30%',
    barrier: '레벨에 따른 보호막 2.5초',
  },
  resources: { mana: '마나', energy: '기력', flow: '기류' },
  reach: {
    global: '전역',
    range: (n) => `사거리 ${n}`,
    blink: (n) => `순간이동 ${n}`,
    shadow: (n) => `그림자 ${n} · 재시전 시 위치 교체`,
    radius: (n) => `반경 ${n}`,
    targeted: (n) => `대상 지정 ${n} · 재시전 시 위치 교체`,
    thrust: (n, t) => `찌르기 ${n} · 3번째: 회오리 ${t}`,
    wall: (s) => `투사체 ${s}초 차단`,
    dash: (n) => `대상을 관통해 돌진 ${n}`,
    airborne: (n) => `${n} · 공중에 뜬 적 필요`,
    charge: (a, b) => `누르고 충전 ${a}→${b}, 떼면 발사`,
    blast: (r, rad) => `사거리 ${r} · 지연 후 폭발 반경 ${rad}`,
    artillery: (n, r) => `${n}발 · 사거리 ${r} · 재시전 시 발사`,
    recastDash: (n) => `사거리 ${n} · 재시전: 표식으로 돌진`,
    guard: (n) => `${n} 내 아군(또는 자신)에게 돌진 · 재시전: 모든 피해 흡혈`,
    stomp: (n) => `반경 ${n} · 재시전: 표식 대상 둔화`,
    kick: (n, k) => `사거리 ${n} · ${k} 걷어차기`,
  },
  hud: {
    goal: (cs) => `승리: 퍼스트 블러드 · 첫 포탑 · 먼저 CS ${cs}`,
    skillPoints: (n) => `스킬 포인트 ${n}`,
    rank: (n) => `${n}레벨`,
    notLearned: '미습득',
    shieldReady: '보호막 준비',
    dead: '사망',
    windup: '선딜레이 · 지금 움직이면 공격 취소',
    backswing: '후딜레이 · 이동 가능 (무빙)',
    ready: '준비',
    whirlwindReady: '회오리 준비',
    autoAttack: '기본 공격',
    info: (fps, hz, locked) => `${fps} fps · 시뮬 ${hz} Hz · 카메라 ${locked ? '고정' : '자유'}`,
    score: (k, d) => `아군 ${k}  —  ${d} 적`,
    farm: (cs, max, enemy, gold) => `CS ${cs}/${max} (적 ${enemy})  ·  ${gold} 골드`,
    you: '나', enemy: '적',
  },
  floats: { marked: '표식', ignite: '점화', exhaust: '탈진', airborne: '에어본', shield: '보호막', level: '레벨', cancel: '취소', stunned: '기절' },
  status: {
    offline: '오프라인', disconnected: '서버와 연결이 끊겼습니다', practice: '온라인 연습', duel: '온라인 대결',
    room: (id) => `방 ${id}`, waiting: '상대를 기다리는 중…',
    roundTrip: (rtt) => `왕복 ${rtt}`, predictionOn: '예측 켬', predictionOff: '예측 끔',
    roomCode: (code) => `방 코드  ${code}`,
    share: '친구에게 공유하세요: 시작 화면에서 "참가"를 누르고 입력하면 됩니다.',
    waitingBanner: '상대를 기다리는 중…',
  },
  end: {
    victory: '승리', defeat: '패배', backToMenu: '메뉴로 돌아가기',
    reason: (v, r, cs) =>
      r === 'firstBlood'
        ? v ? '퍼스트 블러드: 적 챔피언이 먼저 쓰러졌습니다.' : '퍼스트 블러드: 당신이 먼저 쓰러졌습니다.'
        : r === 'firstTurret'
          ? v ? '첫 포탑: 적 포탑을 파괴했습니다.' : '첫 포탑: 아군 포탑이 먼저 무너졌습니다.'
          : r === 'forfeit'
            ? v ? '기권: 상대가 경기를 떠났습니다.' : '기권: 당신이 경기를 떠났습니다.'
          : v ? `먼저 CS ${cs}: 당신이 먼저 달성했습니다.` : `먼저 CS ${cs}: 적이 먼저 달성했습니다.`,
    stats: (k, d, cs, e, g) => `K/D ${k}/${d} · CS ${cs} (적 ${e}) · ${g} 골드`,
  },
  cs: {
    choose: '챔피언을 선택하세요!', blindPick: '블라인드 픽',
    findingMatch: '매치 찾는 중', waitingFriend: '친구를 기다리는 중',
    matchFound: '매치를 찾았습니다!',
    lockIn: '확정', lockedIn: '확정됨', picking: '선택 중…', hidden: '로딩 화면에서 공개',
    bot: '봇', search: '검색', all: '전체',
    cancel: '취소', loading: '로딩 중', opponent: '연습 상대', randomNote: '시간이 다 되면 선택한 챔피언으로 확정됩니다. 선택하지 않았다면 무작위입니다.',
    chooseSpell: '소환사 주문 선택',
  },
  names: {
    Wayfinder: '길잡이', 'Exiled Blade': '추방된 검', Shadeblade: '그림자 칼날',
    'Spell Momentum': '주문 가속', 'Arcane Bolt': '비전 화살', 'Rune Orb': '룬 구체', 'Phase Step': '위상 걸음', 'Skyline Barrage': '하늘 포격',
    'Prey on the Weak': '약자 사냥', 'Night Star': '밤별', 'Echo Shadow': '메아리 그림자', 'Umbral Slash': '암영 베기', 'Final Mark': '최후의 표식',
    "Wanderer's Resolve": '방랑자의 결의', 'Gale Thrust': '질풍 찌르기', 'Squall Wall': '돌풍 장벽', 'Drifting Cut': '유랑 베기', 'Final Gale': '최후의 질풍', 'Arcane Ascendant': '비전 승천자', 'Veiled Fist': '눈가린 주먹', 'Momentum': '연격', 'Echo Strike': '메아리 일격', 'Guardian Leap': '수호 도약', 'Thunder Stomp': '천둥 발구르기', 'Serpent Kick': '용사 발차기', 'Mana Torrent': '마나 격류', 'Arc Lance': '비전 창', 'Eye of Ruin': '파멸의 눈', 'Static Orb': '정전기 구체', 'Rite of Ascension': '승천 의식',
    Flash: '점멸', Ignite: '점화', Exhaust: '탈진', Heal: '회복', Barrier: '방어막',
  },
};

const MESSAGES: Record<Lang, Messages> = { en, 'zh-TW': zhTW, ja, ko };

let current: Lang = 'en';

export function setLanguage(lang: Lang): void {
  current = lang;
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

export const language = (): Lang => current;

/** The current language's text. */
export const t = (): Messages => MESSAGES[current];

/** A champion, ability or summoner spell name in the current language. */
export const tName = (name: string): string => MESSAGES[current].names[name] ?? name;
