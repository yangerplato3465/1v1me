/**
 * UI text in each supported language. English is the source; the others follow LoL's own
 * localized terms where LoL has one (cast modes, summoner spells, CS, first blood).
 * The language is picked in Settings and applies from the start page on.
 */
import type { Action } from './keys';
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

type Resource = 'mana' | 'energy' | 'flow' | 'fury';

export interface Messages {
  menu: {
    /** The logo on the main menu. */
    title: string;
    champion: string;
    duel: string;
    create: string; startLevel: string; createNow: string; start: string;
    roomCode: string; roomCodeLabel: string; join: string;
    practiceGroup: string; practice: string; offline: string;
    roomGroup: string;
    settings: string;
    fullscreen: string; exitFullscreen: string;
    musicOn: string; musicOff: string;
    joinNeedsCode: string; connecting: string; rejoining: string;
    noRoom: (code: string) => string;
    cantConnect: (url: string) => string;
  };
  ranged: string; melee: string;
  settings: {
    title: string; language: string; musicVolume: string; sfxVolume: string;
    graphics: string; graphicsAuto: string; graphicsHigh: string; graphicsLow: string; graphicsHint: string;
    castMode: string; perKey: string; useCastMode: string;
    summoners: string;
    cameraStart: string; cameraFree: string; cameraLocked: string;
    lockMode: string; perSide: string; fixed: string;
    autoAttack: string; autoAttackHint: string;
    attackMoveCursor: string; attackMoveHint: string;
    cameraHint: string;
    back: string; save: string;
  };
  /** Settings' list of what each key does. */
  keys: {
    title: string; hint: string; press: string; cantUse: string; reset: string;
    /** The key pressed belonged to another action, which got this one's old key. */
    swapped: (action: string, key: string) => string;
    actions: Record<Action, string>;
  };
  castModes: Record<'quick' | 'quickIndicator' | 'normal', { label: string; hint: string }>;
  summonerBlurbs: Record<SummonerId, string>;
  resources: Record<Resource, string>;
  hud: {
    skillPoints: (n: number) => string;
    shieldReady: string; armor: string; magicResist: string;
    info: (fps: number, hz: number, locked: boolean) => string;
    you: string; enemy: string; potion: string; ward: string;
    /** What the phone next to a name means. */
    byTouch: string;
  };
  /** The buttons of the touch controls. */
  touch: {
    attack: string; minions: string; turrets: string; cancel: string; scoreboard: string; menu: string;
    levelUp: (key: string) => string; artillery: string;
    /** Shown over everything while a phone is held upright. */
    turn: string; turnHint: string; turnFull: string;
  };
  /** The touch part of the settings, and the screen for arranging its buttons. */
  touchSettings: {
    title: string; stick: string; floating: string; fixed: string;
    target: string; champion: string; nearest: string; lowest: string;
    arrange: string; arrangeHint: string; size: string; reset: string;
  };
  /** How to get an iPhone to play in full screen. */
  homeScreen: { title: string; share: string; add: string; open: string; close: string };
  /** The scoreboard shown while Tab is held. */
  score: { title: string; champion: string; level: string; spells: string; items: string; kd: string; goal: (cs: number) => string };
  floats: { marked: string; ignite: string; exhaust: string; airborne: string; shield: string; level: string; cancel: string; stunned: string; dodged: string };
  status: {
    offline: string; disconnected: string; practice: string; duel: string;
    room: (id: string) => string; waiting: string;
    roundTrip: (rtt: string) => string; predictionOn: string; predictionOff: string;
    roomCode: (code: string) => string; share: string; waitingBanner: string;
    /** Your own connection, and the other player's with the seconds they have left. */
    connectionLost: string; reconnecting: string; enemyAway: string; enemyAwayNote: (seconds: number) => string;
  };
  gameMenu: { title: string; note: string; resume: string; forfeit: string; question: string; confirmForfeit: string; keepPlaying: string };
  end: {
    victory: string; defeat: string; backToMenu: string;
    /** The connection never came back: title and explanation. */
    lost: string; lostWhy: string;
    /** The match can't start on this page. */
    failed: string; failedWhy: string; reload: string;
    reason: (victory: boolean, reason: WinReason, cs: number) => string;
    stats: (k: number, d: number, cs: number, enemyCs: number, gold: number) => string;
  };
  /** The starting-item pick at the start of a match. */
  items: {
    choose: string; note: string; suggested: string;
    stats: {
      attackDamage: (n: number) => string; abilityPower: (n: number) => string; health: (n: number) => string;
      abilityHaste: (n: number) => string; lifeSteal: (pct: number) => string;
    };
    /** Passive text by item id. */
    passives: Record<string, string>;
  };
  /** Champion select and the loading screen. */
  cs: {
    choose: string; blindPick: string;
    findingMatch: string; waitingFriend: string;
    startLevel: (n: number) => string; copyCode: string; copyLink: string; copied: string; copyFailed: string;
    matchFound: string;
    lockIn: string; lockedIn: string; picking: string; hidden: string;
    bot: string; search: string; all: string; random: string;
    cancel: string; loading: string;
    /** On the loading screen, once you are ready and the other player isn't. */
    waitingLoad: string;
    randomNote: string; opponent: string; chooseSpell: string;
  };
  /** Champion, ability and summoner spell names, keyed by their English name. */
  names: Record<string, string>;
}

const en: Messages = {
  menu: {
    champion: 'Champion',
    title: '1v1me',
    duel: 'Find a duel',
    create: 'Create a room', startLevel: 'Starting level', createNow: 'Create', start: 'Start',
    roomCode: 'Room code', roomCodeLabel: '4-digit room code', join: 'Join',
    practiceGroup: 'Practice against a bot', practice: 'Online', offline: 'Offline',
    roomGroup: 'Play a friend',
    settings: 'Settings',
    fullscreen: 'Full screen', exitFullscreen: 'Exit full screen',
    musicOn: 'Music: on', musicOff: 'Music: off',
    joinNeedsCode: 'Type the 4-digit room code your friend sees.',
    connecting: 'Connecting…', rejoining: 'Rejoining your match…',
    noRoom: (code) => `No open room with code ${code}. Check the number; the room may be full or closed.`,
    cantConnect: (url) => `Could not connect to ${url}. Is the server running (npm run dev)?`,
  },
  ranged: 'Ranged', melee: 'Melee',
  settings: {
    title: 'Settings', language: 'Language', musicVolume: 'Music volume', sfxVolume: 'Sound effects volume',
    graphics: 'Graphics', graphicsAuto: 'Automatic', graphicsHigh: 'High', graphicsLow: 'Low',
    graphicsHint: 'Automatic starts with everything on, and turns to low if a match runs slowly.',
    castMode: 'Cast mode', perKey: 'Per-key override', useCastMode: 'Use cast mode',
    summoners: 'Summoner spells',
    cameraStart: 'Camera at start', cameraFree: 'Free', cameraLocked: 'Locked to champion',
    lockMode: 'Camera lock mode', perSide: 'Per-side offset', fixed: 'Fixed (centered)',
    autoAttack: 'Auto attack',
    autoAttackHint: 'When idle, attack enemies that come into range. Stop pauses it until your next order.',
    attackMoveCursor: 'Attack move on cursor',
    attackMoveHint: 'Attack move targets the enemy nearest the cursor first, instead of nearest your champion.',
    cameraHint: 'Per-side offset shows more of the enemy side when locked. Pan with the screen edges, arrow keys or by dragging with the middle mouse button.',
    back: 'Back', save: 'Save',
  },
  keys: {
    title: 'Hotkeys', press: 'Press a key', reset: 'Reset to defaults',
    hint: 'Click a key, then press the new one. Escape cancels. Ctrl or Alt + an ability\'s key levels it up.',
    cantUse: 'That key can\'t be used. Press another one, or Escape to cancel.',
    swapped: (action, key) => `That key was in use, so they swapped: ${action} is now on ${key}.`,
    actions: {
      Q: 'Ability Q', W: 'Ability W', E: 'Ability E', R: 'Ability R', D: 'Summoner spell D', F: 'Summoner spell F', potion: 'Potion', ward: 'Place ward',
      attackMove: 'Attack move', stop: 'Stop', championsOnly: 'Champions only (hold)', follow: 'Follow champion (hold)', cameraLock: 'Lock camera', scoreboard: 'Scoreboard (hold)',
    },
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
  resources: { mana: 'mana', energy: 'energy', flow: 'Flow', fury: 'Fury' },
  hud: {
    skillPoints: (n) => `${n} skill point${n > 1 ? 's' : ''} to spend`,
    shieldReady: 'shield ready', armor: 'Armor', magicResist: 'Magic resist',
    info: (fps, hz, locked) => `${fps} fps · sim ${hz} Hz · camera ${locked ? 'locked' : 'free'}`,
    you: 'You', enemy: 'Enemy', potion: 'Potion', ward: 'Ward', byTouch: 'Playing by touch',
  },
  touch: {
    attack: 'Attack', minions: 'Attack minions', turrets: 'Attack turrets', cancel: 'Cancel', scoreboard: 'Scoreboard', menu: 'Menu',
    levelUp: (key) => `Level up ${key}`, artillery: 'Tap the ground to fire',
    turn: 'Turn your device sideways', turnHint: 'Still seeing this? Turn off rotation lock on your device.', turnFull: 'Play in full screen',
  },
  touchSettings: {
    title: 'Touch controls', stick: 'Move stick', floating: 'Where your thumb lands', fixed: 'Always in its place',
    target: 'Attack button hits', champion: 'Champions first', nearest: 'The closest enemy', lowest: 'The lowest health',
    arrange: 'Arrange the buttons', arrangeHint: 'Drag each button to where your thumbs want it.', size: 'Size', reset: 'Reset',
  },
  homeScreen: { title: 'Play in full screen', share: 'Tap Share in your browser.', add: 'Choose “Add to Home Screen”.', open: 'Open 1v1me from your home screen.', close: 'Got it' },
  score: { title: 'Scoreboard', champion: 'Champion', level: 'Level', spells: 'Spells', items: 'Items', kd: 'Kills / Deaths', goal: (cs) => `Win: first blood · first turret · first to ${cs} CS` },
  floats: { marked: 'marked', ignite: 'IGNITE', exhaust: 'EXHAUST', airborne: 'AIRBORNE', shield: 'SHIELD', level: 'LEVEL', cancel: 'cancel', stunned: 'STUNNED', dodged: 'dodged' },
  status: {
    offline: 'offline', disconnected: 'disconnected from server', practice: 'online practice', duel: 'online duel',
    room: (id) => `room ${id}`, waiting: 'waiting for opponent…',
    roundTrip: (rtt) => `round trip ${rtt}`, predictionOn: 'prediction on', predictionOff: 'prediction off',
    roomCode: (code) => `Room code  ${code}`,
    share: 'Send a friend the link, or the code to type in on the start page.',
    waitingBanner: 'Waiting for an opponent…',
    connectionLost: 'Connection lost', reconnecting: 'Reconnecting…', enemyAway: 'Your opponent lost the connection', enemyAwayNote: (n) => `You win in ${n} s if they don't come back.`,
  },
  gameMenu: {
    title: 'Menu', note: 'The match goes on while this is open.', resume: 'Resume', forfeit: 'Forfeit',
    question: 'Give up the match? It counts as a defeat.', confirmForfeit: 'Yes, forfeit', keepPlaying: 'Keep playing',
  },
  end: {
    victory: 'Victory', defeat: 'Defeat', backToMenu: 'Back to menu', lost: 'Connection lost', lostWhy: 'The match could not be rejoined.',
    failed: 'Couldn\'t start', failedWhy: 'Part of the game didn\'t load. Reload to try again.', reload: 'Reload',
    reason: (v, r, cs) =>
      r === 'firstBlood'
        ? v ? 'First blood: the enemy champion died first.' : 'First blood: you died first.'
        : r === 'firstTurret'
          ? v ? 'First turret: you destroyed the enemy turret.' : 'First turret: your turret fell first.'
          : r === 'forfeit'
            ? v ? 'Forfeit: your opponent gave up.' : 'Forfeit: you gave up the match.'
          : v ? `First to ${cs} CS: you got there first.` : `First to ${cs} CS: the enemy got there first.`,
    stats: (k, d, cs, e, g) => `K/D ${k}/${d} · CS ${cs} (enemy ${e}) · ${g} gold`,
  },
  items: {
    choose: 'Choose your starting item', note: 'One Guardian item, as on the Howling Abyss. The match is already on.', suggested: 'Suggested',
    stats: {
      attackDamage: (n) => `+${n} Attack Damage`, abilityPower: (n) => `+${n} Ability Power`, health: (n) => `+${n} Health`,
      abilityHaste: (n) => `+${n} Ability Haste`, lifeSteal: (p) => `+${p}% Life Steal`,
    },
    passives: {
      guardiansOrb: 'Recovery: restores 10 mana every 5 s (champions without mana: 15 health).',
      guardiansHorn: 'Recovery: restores 20 health every 5 s. Undaunted: blocks 15 damage from each champion attack or ability.',
    },
  },
  cs: {
    choose: 'CHOOSE YOUR CHAMPION!', blindPick: 'BLIND PICK',
    findingMatch: 'FINDING MATCH', waitingFriend: 'WAITING FOR YOUR FRIEND',
    startLevel: (n) => `STARTING LEVEL ${n}`, copyCode: 'Copy code', copyLink: 'Copy link', copied: 'Copied!', copyFailed: 'Couldn\'t copy',
    matchFound: 'MATCH FOUND!',
    lockIn: 'LOCK IN', lockedIn: 'LOCKED IN', picking: 'Picking…', hidden: 'Hidden until the game loads',
    bot: 'Bot', search: 'Search', all: 'All', random: 'Random',
    cancel: 'Cancel', loading: 'LOADING', waitingLoad: 'Waiting for your opponent to load', opponent: 'Practice opponent', randomNote: 'When time runs out, your selection locks in — or a random champion if you have none.',
    chooseSpell: 'Choose a summoner spell',
  },
  names: {},
};

const zhTW: Messages = {
  menu: {
    champion: '英雄',
    title: '來單挑啊',
    duel: '尋找對決',
    create: '建立房間', startLevel: '起始等級', createNow: '建立', start: '開始',
    roomCode: '房間代碼', roomCodeLabel: '4 位數房間代碼', join: '加入',
    practiceGroup: '與電腦練習', practice: '線上', offline: '離線',
    roomGroup: '和朋友對戰',
    settings: '設定',
    fullscreen: '全螢幕', exitFullscreen: '離開全螢幕',
    musicOn: '音樂：開', musicOff: '音樂：關',
    joinNeedsCode: '請輸入朋友畫面上的 4 位數房間代碼。',
    connecting: '連線中…', rejoining: '正在重新加入對戰…',
    noRoom: (code) => `找不到代碼為 ${code} 的房間。請確認號碼；房間可能已滿或已關閉。`,
    cantConnect: (url) => `無法連線到 ${url}。伺服器有在執行嗎（npm run dev）？`,
  },
  ranged: '遠程', melee: '近戰',
  settings: {
    title: '設定', language: '語言', musicVolume: '音樂音量', sfxVolume: '音效音量',
    graphics: '畫質', graphicsAuto: '自動', graphicsHigh: '高', graphicsLow: '低',
    graphicsHint: '自動會先開啟所有效果，若對戰不順暢則改為低畫質。',
    castMode: '施放模式', perKey: '個別按鍵設定', useCastMode: '使用施放模式',
    summoners: '召喚師技能',
    cameraStart: '開場鏡頭', cameraFree: '自由', cameraLocked: '鎖定英雄',
    lockMode: '鏡頭鎖定模式', perSide: '依陣營偏移', fixed: '固定（置中）',
    autoAttack: '自動攻擊',
    autoAttackHint: '閒置時自動攻擊進入範圍的敵人。按停止鍵會暫停，直到下一個指令。',
    attackMoveCursor: '以游標為準的攻擊移動',
    attackMoveHint: '攻擊移動會優先攻擊最靠近游標的敵人，而不是最靠近英雄的敵人。',
    cameraHint: '依陣營偏移在鎖定時能看到更多敵方區域。用螢幕邊緣、方向鍵或滑鼠中鍵拖曳移動鏡頭。',
    back: '返回', save: '儲存',
  },
  keys: {
    title: '快捷鍵', press: '請按鍵', reset: '恢復預設',
    hint: '點一下按鍵，再按下新的按鍵。按 Esc 取消。Ctrl 或 Alt + 技能鍵可升級該技能。',
    cantUse: '這個按鍵不能使用。請按其他按鍵，或按 Esc 取消。',
    swapped: (action, key) => `該按鍵已被使用，因此互換：${action}現在是 ${key}。`,
    actions: {
      Q: '技能 Q', W: '技能 W', E: '技能 E', R: '技能 R', D: '召喚師技能 D', F: '召喚師技能 F', potion: '藥水', ward: '放置守衛',
      attackMove: '攻擊移動', stop: '停止', championsOnly: '只鎖定英雄（按住）', follow: '跟隨英雄（按住）', cameraLock: '鎖定鏡頭', scoreboard: '計分板（按住）',
    },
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
  resources: { mana: '魔力', energy: '能量', flow: '劍意', fury: '怒氣' },
  hud: {
    skillPoints: (n) => `${n} 點技能點可用`,
    shieldReady: '護盾就緒', armor: '物理防禦', magicResist: '魔法防禦',
    info: (fps, hz, locked) => `${fps} fps · 模擬 ${hz} Hz · 鏡頭${locked ? '鎖定' : '自由'}`,
    you: '你', enemy: '敵人', potion: '藥水', ward: '守衛', byTouch: '使用觸控操作',
  },
  touch: {
    attack: '攻擊', minions: '攻擊小兵', turrets: '攻擊防禦塔', cancel: '取消', scoreboard: '計分板', menu: '選單',
    levelUp: (key) => `升級 ${key}`, artillery: '點擊地面開火',
    turn: '請將裝置轉為橫向', turnHint: '畫面沒有轉動嗎？請關閉裝置的螢幕方向鎖定。', turnFull: '以全螢幕遊玩',
  },
  touchSettings: {
    title: '觸控操作', stick: '移動搖桿', floating: '跟隨拇指位置', fixed: '固定位置',
    target: '攻擊鍵優先攻擊', champion: '英雄優先', nearest: '最近的敵人', lowest: '血量最低的敵人',
    arrange: '調整按鍵位置', arrangeHint: '將按鍵拖到拇指順手的位置。', size: '大小', reset: '重設',
  },
  homeScreen: { title: '以全螢幕遊玩', share: '在瀏覽器中點選「分享」。', add: '選擇「加入主畫面」。', open: '從主畫面開啟遊戲。', close: '知道了' },
  score: { title: '計分板', champion: '英雄', level: '等級', spells: '技能', items: '裝備', kd: '擊殺 / 死亡', goal: (cs) => `勝利條件：首殺 · 首座防禦塔 · 率先 ${cs} 補刀` },
  floats: { marked: '標記', ignite: '點燃', exhaust: '虛弱', airborne: '擊飛', shield: '護盾', level: '等級', cancel: '取消', stunned: '暈眩', dodged: '閃避' },
  status: {
    offline: '離線', disconnected: '已與伺服器斷線', practice: '線上練習', duel: '線上對決',
    room: (id) => `房間 ${id}`, waiting: '等待對手中…',
    roundTrip: (rtt) => `延遲 ${rtt}`, predictionOn: '預測開啟', predictionOff: '預測關閉',
    roomCode: (code) => `房間代碼  ${code}`,
    share: '把連結傳給朋友，或請對方在開始畫面輸入代碼。',
    waitingBanner: '等待對手中…',
    connectionLost: '連線中斷', reconnecting: '重新連線中…', enemyAway: '對手連線中斷', enemyAwayNote: (n) => `若對手在 ${n} 秒內沒有回來，你就獲勝。`,
  },
  gameMenu: {
    title: '選單', note: '選單開啟時，對戰仍會繼續。', resume: '繼續遊戲', forfeit: '投降',
    question: '要放棄這場對戰嗎？這會算作落敗。', confirmForfeit: '確定投降', keepPlaying: '繼續對戰',
  },
  end: {
    victory: '勝利', defeat: '失敗', backToMenu: '返回選單', lost: '連線中斷', lostWhy: '無法重新加入對戰。',
    failed: '無法開始', failedWhy: '部分遊戲內容載入失敗，請重新載入再試一次。', reload: '重新載入',
    reason: (v, r, cs) =>
      r === 'firstBlood'
        ? v ? '首殺：敵方英雄先陣亡。' : '首殺：你先陣亡了。'
        : r === 'firstTurret'
          ? v ? '首座防禦塔：你摧毀了敵方防禦塔。' : '首座防禦塔：你的防禦塔先被摧毀。'
          : r === 'forfeit'
            ? v ? '投降：對手放棄了對戰。' : '投降：你放棄了對戰。'
          : v ? `率先 ${cs} 補刀：你先達成了。` : `率先 ${cs} 補刀：敵方先達成了。`,
    stats: (k, d, cs, e, g) => `K/D ${k}/${d} · 補刀 ${cs}（敵方 ${e}） · ${g} 金幣`,
  },
  items: {
    choose: '選擇你的起始裝備', note: '如同嚎哭深淵，選一件守護者裝備。對戰已經開始。', suggested: '推薦',
    stats: {
      attackDamage: (n) => `+${n} 攻擊力`, abilityPower: (n) => `+${n} 魔法攻擊`, health: (n) => `+${n} 生命`,
      abilityHaste: (n) => `+${n} 技能加速`, lifeSteal: (p) => `+${p}% 物理吸血`,
    },
    passives: {
      guardiansOrb: '恢復：每 5 秒回復 10 魔力（無魔力英雄：回復 15 生命）。',
      guardiansHorn: '恢復：每 5 秒回復 20 生命。無畏：每次英雄普攻或技能減免 15 傷害。',
    },
  },
  cs: {
    choose: '選擇你的英雄！', blindPick: '盲選模式',
    findingMatch: '正在尋找對戰', waitingFriend: '等待朋友加入',
    startLevel: (n) => `起始等級 ${n}`, copyCode: '複製代碼', copyLink: '複製連結', copied: '已複製！', copyFailed: '無法複製',
    matchFound: '已找到對戰！',
    lockIn: '鎖定', lockedIn: '已鎖定', picking: '選擇中…', hidden: '遊戲載入時揭曉',
    bot: '電腦', search: '搜尋', all: '全部', random: '隨機',
    cancel: '取消', loading: '載入中', waitingLoad: '正在等待對手載入', opponent: '練習對手', randomNote: '時間到時會鎖定你選中的英雄；若尚未選擇則隨機分配。',
    chooseSpell: '選擇召喚師技能',
  },
  names: {
    Wayfinder: '尋路者', 'Exiled Blade': '流放之刃', Shadeblade: '影刃',
    'Spell Momentum': '法術動能', 'Arcane Bolt': '奧術飛彈', 'Rune Orb': '符文寶珠', 'Phase Step': '相位步', 'Skyline Barrage': '天際彈幕',
    'Prey on the Weak': '弱肉強食', 'Night Star': '夜星', 'Echo Shadow': '回聲之影', 'Umbral Slash': '冥影斬', 'Final Mark': '終結印記',
    "Wanderer's Resolve": '浪人之心', 'Gale Thrust': '疾風突刺', 'Squall Wall': '狂風之牆', 'Drifting Cut': '流風斬', 'Final Gale': '終焉之風', 'Arcane Ascendant': '奧術飛昇者', 'Veiled Fist': '蒙眼拳師', "Guardian's Blade": '守護者之刃', "Guardian's Hammer": '守護者之錘', "Guardian's Orb": '守護者之球', "Guardian's Horn": '守護者之角', 'Momentum': '連擊', 'Echo Strike': '回音擊', 'Guardian Leap': '守護之躍', 'Thunder Stomp': '雷霆踏', 'Serpent Kick': '蛟龍踢', 'Mana Torrent': '法力湧泉', 'Arc Lance': '奧術長槍', 'Eye of Ruin': '毀滅之眼', 'Static Orb': '靜電寶珠', 'Rite of Ascension': '飛昇儀式',
    'Crescent Maw': '彎月巨顎', 'Ember Warden': '餘燼守衛', 'Rising Wrath': '怒意高漲', 'Crescent Reap': '彎月橫斬', 'Savage Rend': '蠻橫撕裂', 'Tearing Rush': '裂地突進', 'Sunken Tyrant': '沉淵暴君', 'Rising Tempo': '漸入佳境', 'Brazier Leap': '火盆躍擊', 'Kindled Strike': '燃火一擊', 'Ashen Guard': '灰燼守勢', 'Everburning': '長明不熄',
    Flash: '閃現', Ignite: '點燃', Exhaust: '虛弱', Heal: '治癒術', Barrier: '光盾',
  },
};

const ja: Messages = {
  menu: {
    champion: 'チャンピオン',
    title: '1v1me',
    duel: 'デュエルを探す',
    create: 'ルームを作成', startLevel: '開始レベル', createNow: '作成', start: '開始',
    roomCode: 'ルームコード', roomCodeLabel: '4桁のルームコード', join: '参加',
    practiceGroup: 'ボットと練習', practice: 'オンライン', offline: 'オフライン',
    roomGroup: '友達と対戦',
    settings: '設定',
    fullscreen: '全画面', exitFullscreen: '全画面を終了',
    musicOn: '音楽：オン', musicOff: '音楽：オフ',
    joinNeedsCode: '友達の画面に表示されている4桁のルームコードを入力してください。',
    connecting: '接続中…', rejoining: '試合に復帰しています…',
    noRoom: (code) => `コード ${code} の空きルームがありません。番号を確認してください。満員か閉じられた可能性があります。`,
    cantConnect: (url) => `${url} に接続できません。サーバーは起動していますか（npm run dev）？`,
  },
  ranged: '遠距離', melee: '近接',
  settings: {
    title: '設定', language: '言語', musicVolume: '音楽の音量', sfxVolume: '効果音の音量',
    graphics: '画質', graphicsAuto: '自動', graphicsHigh: '高', graphicsLow: '低',
    graphicsHint: '自動では最高画質で始まり、試合の動きが重いと低画質に切り替わります。',
    castMode: 'キャストモード', perKey: 'キーごとの設定', useCastMode: 'キャストモードに従う',
    summoners: 'サモナースペル',
    cameraStart: '開始時のカメラ', cameraFree: 'フリー', cameraLocked: 'チャンピオンにロック',
    lockMode: 'カメラロックモード', perSide: '陣営オフセット', fixed: '固定（中央）',
    autoAttack: '自動攻撃',
    autoAttackHint: '待機中、射程内に入った敵を攻撃します。停止キーで次の指示まで止まります。',
    attackMoveCursor: 'カーソル基準のアタックムーブ',
    attackMoveHint: 'アタックムーブで、チャンピオンではなくカーソルに最も近い敵を優先します。',
    cameraHint: '陣営オフセットはロック時に敵側をより広く表示します。画面端、矢印キー、マウス中ボタンのドラッグでカメラを移動。',
    back: '戻る', save: '保存',
  },
  keys: {
    title: 'ホットキー', press: 'キーを押す', reset: '初期設定に戻す',
    hint: 'キーをクリックしてから、新しいキーを押してください。Esc でキャンセル。Ctrl か Alt + スキルのキーでそのスキルを強化します。',
    cantUse: 'そのキーは使えません。別のキーを押すか、Esc でキャンセルしてください。',
    swapped: (action, key) => `使用中のキーだったため入れ替えました：${action} は ${key} になりました。`,
    actions: {
      Q: 'スキル Q', W: 'スキル W', E: 'スキル E', R: 'スキル R', D: 'サモナースペル D', F: 'サモナースペル F', potion: 'ポーション', ward: 'ワードを置く',
      attackMove: 'アタックムーブ', stop: '停止', championsOnly: 'チャンピオンのみ（長押し）', follow: 'チャンピオン追従（長押し）', cameraLock: 'カメラロック', scoreboard: 'スコアボード（長押し）',
    },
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
  resources: { mana: 'マナ', energy: '気', flow: 'フロー', fury: 'フューリー' },
  hud: {
    skillPoints: (n) => `スキルポイント ${n}`,
    shieldReady: 'シールド準備完了', armor: '物理防御', magicResist: '魔法防御',
    info: (fps, hz, locked) => `${fps} fps · シム ${hz} Hz · カメラ${locked ? 'ロック' : 'フリー'}`,
    you: 'あなた', enemy: '敵', potion: 'ポーション', ward: 'ワード', byTouch: 'タッチ操作でプレイ中',
  },
  touch: {
    attack: '攻撃', minions: 'ミニオンを攻撃', turrets: 'タワーを攻撃', cancel: 'キャンセル', scoreboard: 'スコアボード', menu: 'メニュー',
    levelUp: (key) => `${key} をレベルアップ`, artillery: '地面をタップして発射',
    turn: '横向きにしてください', turnHint: '回転しない場合は、画面の回転ロックを解除してください。', turnFull: '全画面でプレイ',
  },
  touchSettings: {
    title: 'タッチ操作', stick: '移動スティック', floating: '触れた場所に出す', fixed: '常に同じ場所',
    target: '攻撃ボタンの対象', champion: 'チャンピオン優先', nearest: '一番近い敵', lowest: '体力が最も低い敵',
    arrange: 'ボタンの配置を変える', arrangeHint: 'ボタンを押しやすい場所へドラッグしてください。', size: '大きさ', reset: 'リセット',
  },
  homeScreen: { title: '全画面でプレイ', share: 'ブラウザの「共有」をタップします。', add: '「ホーム画面に追加」を選びます。', open: 'ホーム画面から 1v1me を開きます。', close: 'OK' },
  score: { title: 'スコアボード', champion: 'チャンピオン', level: 'レベル', spells: 'スペル', items: 'アイテム', kd: 'キル / デス', goal: (cs) => `勝利条件：ファーストブラッド · 最初のタワー · 先に ${cs} CS` },
  floats: { marked: 'マーク', ignite: 'イグナイト', exhaust: 'イグゾースト', airborne: '打ち上げ', shield: 'シールド', level: 'レベル', cancel: 'キャンセル', stunned: 'スタン', dodged: '回避' },
  status: {
    offline: 'オフライン', disconnected: 'サーバーから切断されました', practice: 'オンライン練習', duel: 'オンラインデュエル',
    room: (id) => `ルーム ${id}`, waiting: '対戦相手を待っています…',
    roundTrip: (rtt) => `往復 ${rtt}`, predictionOn: '予測オン', predictionOff: '予測オフ',
    roomCode: (code) => `ルームコード  ${code}`,
    share: '友達にリンクを送るか、スタート画面でコードを入力してもらいましょう。',
    waitingBanner: '対戦相手を待っています…',
    connectionLost: '接続が切れました', reconnecting: '再接続中…', enemyAway: '対戦相手の接続が切れました', enemyAwayNote: (n) => `${n} 秒以内に戻らなければ、あなたの勝ちです。`,
  },
  gameMenu: {
    title: 'メニュー', note: 'メニューを開いている間も試合は続きます。', resume: 'ゲームに戻る', forfeit: '降参',
    question: '試合をあきらめますか？敗北になります。', confirmForfeit: '降参する', keepPlaying: '試合を続ける',
  },
  end: {
    victory: '勝利', defeat: '敗北', backToMenu: 'メニューに戻る', lost: '接続切れ', lostWhy: '試合に復帰できませんでした。',
    failed: '開始できませんでした', failedWhy: 'ゲームの一部を読み込めませんでした。再読み込みしてください。', reload: '再読み込み',
    reason: (v, r, cs) =>
      r === 'firstBlood'
        ? v ? 'ファーストブラッド：敵チャンピオンが先に倒れました。' : 'ファーストブラッド：あなたが先に倒れました。'
        : r === 'firstTurret'
          ? v ? '最初のタワー：敵のタワーを破壊しました。' : '最初のタワー：味方のタワーが先に倒れました。'
          : r === 'forfeit'
            ? v ? '降参：相手が試合をあきらめました。' : '降参：あなたが試合をあきらめました。'
          : v ? `先に ${cs} CS：あなたが先に達成しました。` : `先に ${cs} CS：敵が先に達成しました。`,
    stats: (k, d, cs, e, g) => `K/D ${k}/${d} · CS ${cs}（敵 ${e}） · ${g} ゴールド`,
  },
  items: {
    choose: '開始アイテムを選択', note: 'ハウリングアビスと同じく、ガーディアンアイテムを 1 つ。試合はもう始まっています。', suggested: 'おすすめ',
    stats: {
      attackDamage: (n) => `+${n} 攻撃力`, abilityPower: (n) => `+${n} 魔力`, health: (n) => `+${n} 体力`,
      abilityHaste: (n) => `+${n} スキルヘイスト`, lifeSteal: (p) => `+${p}% ライフスティール`,
    },
    passives: {
      guardiansOrb: '回復：5 秒ごとにマナを 10 回復（マナのないチャンピオンは体力 15）。',
      guardiansHorn: '回復：5 秒ごとに体力を 20 回復。不屈：チャンピオンの通常攻撃とスキルのダメージを 15 軽減。',
    },
  },
  cs: {
    choose: 'チャンピオンを選択してください！', blindPick: 'ブラインドピック',
    findingMatch: 'マッチを検索中', waitingFriend: '友達を待っています',
    startLevel: (n) => `開始レベル ${n}`, copyCode: 'コードをコピー', copyLink: 'リンクをコピー', copied: 'コピーしました！', copyFailed: 'コピーできませんでした',
    matchFound: 'マッチが見つかりました！',
    lockIn: '決定', lockedIn: '決定済み', picking: '選択中…', hidden: 'ロード画面で公開',
    bot: 'ボット', search: '検索', all: 'すべて', random: 'ランダム',
    cancel: 'キャンセル', loading: 'ロード中', waitingLoad: '対戦相手のロードを待っています', opponent: '練習相手', randomNote: '時間切れになると選択中のチャンピオンで決定します。未選択ならランダムです。',
    chooseSpell: 'サモナースペルを選択',
  },
  names: {
    Wayfinder: 'ウェイファインダー', 'Exiled Blade': '追放の剣', Shadeblade: 'シェイドブレード',
    'Spell Momentum': '魔力の勢い', 'Arcane Bolt': '秘術の矢', 'Rune Orb': 'ルーンオーブ', 'Phase Step': 'フェイズステップ', 'Skyline Barrage': 'スカイライン・バラージ',
    'Prey on the Weak': '弱者狩り', 'Night Star': '夜星', 'Echo Shadow': '残響の影', 'Umbral Slash': '冥影斬', 'Final Mark': '終焉の刻印',
    "Wanderer's Resolve": '流浪者の決意', 'Gale Thrust': '疾風突き', 'Squall Wall': '突風の壁', 'Drifting Cut': '流れ斬り', 'Final Gale': '終の烈風', 'Arcane Ascendant': '秘術の昇華者', 'Veiled Fist': '覆面の拳士', "Guardian's Blade": 'ガーディアンブレード', "Guardian's Hammer": 'ガーディアンハンマー', "Guardian's Orb": 'ガーディアンオーブ', "Guardian's Horn": 'ガーディアンホーン', 'Momentum': '連撃', 'Echo Strike': '残響撃', 'Guardian Leap': '守護の跳躍', 'Thunder Stomp': '雷踏', 'Serpent Kick': '蛟龍蹴', 'Mana Torrent': 'マナの奔流', 'Arc Lance': 'アークランス', 'Eye of Ruin': '破滅の眼', 'Static Orb': 'スタティックオーブ', 'Rite of Ascension': '昇華の儀',
    'Crescent Maw': '三日月の大顎', 'Ember Warden': '残り火の番人', 'Rising Wrath': '高まる怒り', 'Crescent Reap': '三日月薙ぎ', 'Savage Rend': '蛮裂', 'Tearing Rush': '切り裂く突進', 'Sunken Tyrant': '水底の暴君', 'Rising Tempo': '高まる調子', 'Brazier Leap': '火鉢の跳躍', 'Kindled Strike': '熾火の一撃', 'Ashen Guard': '灰の構え', 'Everburning': '不滅の炎',
    Flash: 'フラッシュ', Ignite: 'イグナイト', Exhaust: 'イグゾースト', Heal: 'ヒール', Barrier: 'バリア',
  },
};

const ko: Messages = {
  menu: {
    champion: '챔피언',
    title: '1v1me',
    duel: '대결 찾기',
    create: '방 만들기', startLevel: '시작 레벨', createNow: '만들기', start: '시작',
    roomCode: '방 코드', roomCodeLabel: '4자리 방 코드', join: '참가',
    practiceGroup: '봇과 연습', practice: '온라인', offline: '오프라인',
    roomGroup: '친구와 대전',
    settings: '설정',
    fullscreen: '전체 화면', exitFullscreen: '전체 화면 종료',
    musicOn: '음악: 켜짐', musicOff: '음악: 꺼짐',
    joinNeedsCode: '친구 화면에 보이는 4자리 방 코드를 입력하세요.',
    connecting: '연결 중…', rejoining: '대전에 다시 참가하는 중…',
    noRoom: (code) => `코드 ${code}인 열린 방이 없습니다. 번호를 확인하세요. 방이 가득 찼거나 닫혔을 수 있습니다.`,
    cantConnect: (url) => `${url}에 연결할 수 없습니다. 서버가 실행 중인가요(npm run dev)?`,
  },
  ranged: '원거리', melee: '근접',
  settings: {
    title: '설정', language: '언어', musicVolume: '음악 음량', sfxVolume: '효과음 음량',
    graphics: '그래픽', graphicsAuto: '자동', graphicsHigh: '높음', graphicsLow: '낮음',
    graphicsHint: '자동은 모든 효과를 켠 상태로 시작하고, 대전이 느려지면 낮음으로 바꿉니다.',
    castMode: '시전 방식', perKey: '키별 설정', useCastMode: '시전 방식 따르기',
    summoners: '소환사 주문',
    cameraStart: '시작 시 카메라', cameraFree: '자유', cameraLocked: '챔피언에 고정',
    lockMode: '카메라 고정 방식', perSide: '진영별 오프셋', fixed: '고정 (중앙)',
    autoAttack: '자동 공격',
    autoAttackHint: '가만히 있을 때 사거리에 들어온 적을 공격합니다. 정지 키를 누르면 다음 명령까지 멈춥니다.',
    attackMoveCursor: '커서 기준 공격 이동',
    attackMoveHint: '공격 이동 시 챔피언이 아닌 커서에 가장 가까운 적을 먼저 공격합니다.',
    cameraHint: '진영별 오프셋은 고정 시 적 진영을 더 보여 줍니다. 화면 가장자리, 방향키, 마우스 가운데 버튼 드래그로 카메라를 움직입니다.',
    back: '뒤로', save: '저장',
  },
  keys: {
    title: '단축키', press: '키를 누르세요', reset: '기본값으로',
    hint: '키를 클릭한 다음 새 키를 누르세요. Esc로 취소합니다. Ctrl 또는 Alt + 스킬 키로 스킬 레벨을 올립니다.',
    cantUse: '사용할 수 없는 키입니다. 다른 키를 누르거나 Esc로 취소하세요.',
    swapped: (action, key) => `이미 쓰던 키라서 서로 바꿨습니다: ${action} 키가 이제 ${key}입니다.`,
    actions: {
      Q: '스킬 Q', W: '스킬 W', E: '스킬 E', R: '스킬 R', D: '소환사 주문 D', F: '소환사 주문 F', potion: '물약', ward: '와드 설치',
      attackMove: '공격 이동', stop: '정지', championsOnly: '챔피언만 (누르고 있기)', follow: '챔피언 따라가기 (누르고 있기)', cameraLock: '카메라 고정', scoreboard: '점수판 (누르고 있기)',
    },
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
  resources: { mana: '마나', energy: '기력', flow: '기류', fury: '분노' },
  hud: {
    skillPoints: (n) => `스킬 포인트 ${n}`,
    shieldReady: '보호막 준비', armor: '방어력', magicResist: '마법 저항력',
    info: (fps, hz, locked) => `${fps} fps · 시뮬 ${hz} Hz · 카메라 ${locked ? '고정' : '자유'}`,
    you: '나', enemy: '적', potion: '물약', ward: '와드', byTouch: '터치로 플레이 중',
  },
  touch: {
    attack: '공격', minions: '미니언 공격', turrets: '포탑 공격', cancel: '취소', scoreboard: '점수판', menu: '메뉴',
    levelUp: (key) => `${key} 레벨 올리기`, artillery: '바닥을 눌러 발사',
    turn: '기기를 가로로 돌려 주세요', turnHint: '화면이 돌아가지 않으면 기기의 화면 회전 잠금을 해제하세요.', turnFull: '전체 화면으로 플레이',
  },
  touchSettings: {
    title: '터치 조작', stick: '이동 스틱', floating: '엄지가 닿는 곳', fixed: '항상 같은 자리',
    target: '공격 버튼 대상', champion: '챔피언 우선', nearest: '가장 가까운 적', lowest: '체력이 가장 낮은 적',
    arrange: '버튼 배치 바꾸기', arrangeHint: '버튼을 엄지가 닿기 편한 곳으로 끌어다 놓으세요.', size: '크기', reset: '초기화',
  },
  homeScreen: { title: '전체 화면으로 플레이', share: '브라우저에서 공유를 누르세요.', add: '“홈 화면에 추가”를 선택하세요.', open: '홈 화면에서 1v1me를 여세요.', close: '확인' },
  score: { title: '점수판', champion: '챔피언', level: '레벨', spells: '주문', items: '아이템', kd: '킬 / 데스', goal: (cs) => `승리: 퍼스트 블러드 · 첫 포탑 · 먼저 CS ${cs}` },
  floats: { marked: '표식', ignite: '점화', exhaust: '탈진', airborne: '에어본', shield: '보호막', level: '레벨', cancel: '취소', stunned: '기절', dodged: '회피' },
  status: {
    offline: '오프라인', disconnected: '서버와 연결이 끊겼습니다', practice: '온라인 연습', duel: '온라인 대결',
    room: (id) => `방 ${id}`, waiting: '상대를 기다리는 중…',
    roundTrip: (rtt) => `왕복 ${rtt}`, predictionOn: '예측 켬', predictionOff: '예측 끔',
    roomCode: (code) => `방 코드  ${code}`,
    share: '친구에게 링크를 보내거나, 시작 화면에서 코드를 입력하게 하세요.',
    waitingBanner: '상대를 기다리는 중…',
    connectionLost: '연결 끊김', reconnecting: '다시 연결하는 중…', enemyAway: '상대의 연결이 끊겼습니다', enemyAwayNote: (n) => `${n}초 안에 돌아오지 않으면 승리합니다.`,
  },
  gameMenu: {
    title: '메뉴', note: '메뉴가 열려 있어도 경기는 계속됩니다.', resume: '게임으로 돌아가기', forfeit: '기권',
    question: '경기를 포기하시겠습니까? 패배로 처리됩니다.', confirmForfeit: '기권하기', keepPlaying: '계속하기',
  },
  end: {
    victory: '승리', defeat: '패배', backToMenu: '메뉴로 돌아가기', lost: '연결 끊김', lostWhy: '대전에 다시 참가할 수 없습니다.',
    failed: '시작할 수 없습니다', failedWhy: '게임 일부를 불러오지 못했습니다. 새로고침해 주세요.', reload: '새로고침',
    reason: (v, r, cs) =>
      r === 'firstBlood'
        ? v ? '퍼스트 블러드: 적 챔피언이 먼저 쓰러졌습니다.' : '퍼스트 블러드: 당신이 먼저 쓰러졌습니다.'
        : r === 'firstTurret'
          ? v ? '첫 포탑: 적 포탑을 파괴했습니다.' : '첫 포탑: 아군 포탑이 먼저 무너졌습니다.'
          : r === 'forfeit'
            ? v ? '기권: 상대가 경기를 포기했습니다.' : '기권: 당신이 경기를 포기했습니다.'
          : v ? `먼저 CS ${cs}: 당신이 먼저 달성했습니다.` : `먼저 CS ${cs}: 적이 먼저 달성했습니다.`,
    stats: (k, d, cs, e, g) => `K/D ${k}/${d} · CS ${cs} (적 ${e}) · ${g} 골드`,
  },
  items: {
    choose: '시작 아이템 선택', note: '칼바람 나락처럼 수호자 아이템 하나를 고르세요. 경기는 이미 시작됐습니다.', suggested: '추천',
    stats: {
      attackDamage: (n) => `+${n} 공격력`, abilityPower: (n) => `+${n} 주문력`, health: (n) => `+${n} 체력`,
      abilityHaste: (n) => `+${n} 스킬 가속`, lifeSteal: (p) => `+${p}% 생명력 흡수`,
    },
    passives: {
      guardiansOrb: '회복: 5초마다 마나 10 회복 (마나가 없는 챔피언: 체력 15).',
      guardiansHorn: '회복: 5초마다 체력 20 회복. 불굴: 챔피언의 기본 공격과 스킬 피해를 15 막습니다.',
    },
  },
  cs: {
    choose: '챔피언을 선택하세요!', blindPick: '블라인드 픽',
    findingMatch: '매치 찾는 중', waitingFriend: '친구를 기다리는 중',
    startLevel: (n) => `시작 레벨 ${n}`, copyCode: '코드 복사', copyLink: '링크 복사', copied: '복사됨!', copyFailed: '복사하지 못했습니다',
    matchFound: '매치를 찾았습니다!',
    lockIn: '확정', lockedIn: '확정됨', picking: '선택 중…', hidden: '로딩 화면에서 공개',
    bot: '봇', search: '검색', all: '전체', random: '무작위',
    cancel: '취소', loading: '로딩 중', waitingLoad: '상대의 로딩을 기다리는 중', opponent: '연습 상대', randomNote: '시간이 다 되면 선택한 챔피언으로 확정됩니다. 선택하지 않았다면 무작위입니다.',
    chooseSpell: '소환사 주문 선택',
  },
  names: {
    Wayfinder: '길잡이', 'Exiled Blade': '추방된 검', Shadeblade: '그림자 칼날',
    'Spell Momentum': '주문 가속', 'Arcane Bolt': '비전 화살', 'Rune Orb': '룬 구체', 'Phase Step': '위상 걸음', 'Skyline Barrage': '하늘 포격',
    'Prey on the Weak': '약자 사냥', 'Night Star': '밤별', 'Echo Shadow': '메아리 그림자', 'Umbral Slash': '암영 베기', 'Final Mark': '최후의 표식',
    "Wanderer's Resolve": '방랑자의 결의', 'Gale Thrust': '질풍 찌르기', 'Squall Wall': '돌풍 장벽', 'Drifting Cut': '유랑 베기', 'Final Gale': '최후의 질풍', 'Arcane Ascendant': '비전 승천자', 'Veiled Fist': '눈가린 주먹', "Guardian's Blade": '수호자의 검', "Guardian's Hammer": '수호자의 망치', "Guardian's Orb": '수호자의 보주', "Guardian's Horn": '수호자의 뿔피리', 'Momentum': '연격', 'Echo Strike': '메아리 일격', 'Guardian Leap': '수호 도약', 'Thunder Stomp': '천둥 발구르기', 'Serpent Kick': '용사 발차기', 'Mana Torrent': '마나 격류', 'Arc Lance': '비전 창', 'Eye of Ruin': '파멸의 눈', 'Static Orb': '정전기 구체', 'Rite of Ascension': '승천 의식',
    'Crescent Maw': '초승달 아귀', 'Ember Warden': '잿불 파수꾼', 'Rising Wrath': '차오르는 분노', 'Crescent Reap': '초승달 베기', 'Savage Rend': '야만의 난도질', 'Tearing Rush': '찢는 돌진', 'Sunken Tyrant': '가라앉은 폭군', 'Rising Tempo': '고조되는 박자', 'Brazier Leap': '화로 도약', 'Kindled Strike': '불붙은 일격', 'Ashen Guard': '잿빛 방어', 'Everburning': '꺼지지 않는 불',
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
