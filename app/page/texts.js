const LANGUAGES = ['zh-Hant', 'en'];

const count = (number, word) => `${number} ${word}${number === 1 ? '' : 's'}`;

/**
 * Everything the page says, in the order of LANGUAGES. The page is in index.html: `data-text`
 * there names the text of an element, and `data-title`, `data-label` and `data-placeholder` those
 * of its attributes.
 */
const TEXTS = {
  // the page
  locale: ['zh-TW', 'en'],
  records: ['編輯紀錄…', 'Projects…'],
  tabs: ['功能', 'Functions'],
  combine: ['組合影片', 'Combine'],
  patch: ['修補', 'Patches'],
  key: ['去背', 'Background'],
  output: ['輸出', 'Export'],
  summary: [
    (frames, seconds) => `共 ${frames} 張${seconds === null ? '' : `，長 ${seconds} 秒`}`,
    (frames, seconds) => `${count(frames, 'frame')}${seconds === null ? '' : `, ${seconds} s`}`,
  ],
  dropFolders: ['放開就會加入', 'Drop to add'],
  dropVideo: ['放開就會打開影片裡的編輯紀錄', 'Drop to open the project in the video'],
  serverGone: [
    '連不到工具。請確認黑色視窗還開著，再重新整理網頁，或重新執行 combine-video.bat。',
    'The tool does not answer. Check that the black window is still open and reload the page, or run combine-video.bat again.',
  ],

  // folders
  folders: ['資料夾', 'Folders'],
  addFolders: ['加入資料夾…', 'Add folders…'],
  foldersHint: [
    '從上到下依序播放。選上一層資料夾，裡面有 PNG 的資料夾會全部加入。瀏覽器會先問你同不同意，檔案只會留在這台電腦。',
    'They play from top to bottom. Choose a parent folder to add all folders with PNG files in it. The browser asks for your permission first. The files stay on this computer.',
  ],
  unnamedFolder: ['圖片', 'Pictures'],
  moveEarlier: ['往前移', 'Move up'],
  moveLater: ['往後移', 'Move down'],
  remove: ['移除', 'Remove'],
  firstBefore: ['從第', 'From frame'],
  lastBefore: ['到第', 'to'],
  numberAfter: ['張', ''],
  everyBefore: ['每', '1 of every'],
  everyAfter: ['張取 1 張', ''],
  firstOf: [(folder) => `${folder}：從第幾張`, (folder) => `${folder}: first frame`],
  lastOf: [(folder) => `${folder}：到第幾張`, (folder) => `${folder}: last frame`],
  everyOf: [(folder) => `${folder}：每幾張取一張`, (folder) => `${folder}: use one of every`],
  sliderOf: [(folder) => `${folder}：看第幾張`, (folder) => `${folder}: frame to show`],
  startHere: ['從這張開始', 'Start here'],
  endHere: ['到這張結束', 'End here'],
  startHereHint: [
    (number) => `把第 ${number} 張設成開頭（快速鍵 I）`,
    (number) => `Make frame ${number} the first one (key I)`,
  ],
  endHereHint: [
    (number) => `把第 ${number} 張設成結尾（快速鍵 O）`,
    (number) => `Make frame ${number} the last one (key O)`,
  ],
  badNumbers: [
    (total) => `數字要在 1 到 ${total} 之間，開頭不能在結尾之後。`,
    (total) => `Use numbers from 1 to ${total}. The first frame cannot come after the last.`,
  ],
  otherSize: [
    (size, first) => `圖片大小是 ${size}，和第一張的 ${first} 不同，不能接在一起。`,
    (size, first) => `These pictures are ${size}, but the first one is ${first}. They cannot be joined.`,
  ],
  usedOf: [
    (total, used, size) => `共 ${total} 張，用 ${used} 張，${size}`,
    (total, used, size) => `Uses ${used} of ${count(total, 'frame')}, ${size}`,
  ],
  noPictures: ['這裡面沒有 PNG 圖片。', 'There are no PNG files in it. '],
  damagedFolder: [
    (folder) => `「${folder}」裡有讀不到的 PNG，沒有加入。`,
    (folder) => `"${folder}" was not added, because it has a PNG file that cannot be read. `,
  ],
  folderUnreadable: ['讀不到這個資料夾，請再試一次。', 'This folder cannot be read. Try again. '],
  changedFolder: [
    (folder) => `「${folder}」裡的圖片和上次不同，請檢查張數、修補和去背。`,
    (folder) =>
      `The pictures in "${folder}" have changed. Check the frames, the patches and the background. `,
  ],

  // patches
  shapes: {
    rectangle: ['方形', 'Rectangle'],
    ellipse: ['橢圓形', 'Ellipse'],
    spot: ['小塊', 'Spot'],
    brush: ['筆刷', 'Brush'],
  },
  addRectangle: ['＋ 方形', '+ Rectangle'],
  addEllipse: ['＋ 橢圓形', '+ Ellipse'],
  fill: ['蓋上的顏色', 'Color to cover with'],
  fillGreen: ['綠幕（變透明）', 'Green screen (transparent)'],
  fillBackground: ['背景的顏色', 'Color of the background'],
  fillColor: ['顏色', 'Color'],
  pickColor: ['從畫面吸', 'Pick from picture'],
  frames: ['用在哪些圖片', 'Frames to use it for'],
  allFrames: ['全部', 'All'],
  spanBefore: ['全片第', 'Frames'],
  spanTo: ['到', 'to'],
  spanFirst: ['修補從第幾張', 'First frame of the patch'],
  spanLast: ['修補到第幾張', 'Last frame of the patch'],
  notUsed: ['沒有用到', 'not used'],
  someFrames: [
    (parts) => `全片第 ${parts.join('、')} 張`,
    (parts) => `${parts.length === 1 && !`${parts[0]}`.includes('–') ? 'frame' : 'frames'} ${parts.join(', ')}`,
  ],
  everyFrame: ['全部', 'all frames'],
  labelWithFrames: [(label, frames) => `${label}（${frames}）`, (label, frames) => `${label} (${frames})`],
  delete: ['刪除', 'Delete'],
  deleteOf: [(name) => `刪除 ${name}`, (name) => `Delete ${name}`],
  patchHint: [
    '蓋住固定位置上多餘的東西。原本的圖片不會被改動。',
    'Cover what stands at a fixed place. The original pictures are not changed.',
  ],
  drawHint: [
    '在畫面上拖出要蓋住的範圍，按 Esc 取消。',
    'Drag over the area to cover. Esc cancels.',
  ],
  pickHint: [
    '在畫面上點一下要用的顏色，按 Esc 取消。',
    'Click the color to use in the picture. Esc cancels.',
  ],

  // the background
  removeGreen: ['去除綠幕', 'Remove green screen'],
  keyedFormat: [
    '輸出透明背景的 WebM，適合疊在其他畫面上',
    'Makes a WebM with a transparent background, to put over something else',
  ],
  unkeyedFormat: [
    '關閉時畫面原樣接起來，輸出 MP4',
    'While it is off, the pictures are joined as they are into an MP4',
  ],
  notGreen: [
    (folders) =>
      `${folders.map((folder) => `「${folder}」`).join('')}的背景不是單純的綠色，不能去背。請關閉去除綠幕，或移除這些資料夾。`,
    (folders) =>
      `The background is not plain green in ${folders.map((folder) => `"${folder}"`).join(', ')}, so it cannot be removed. Switch Remove green screen off, or remove these folders.`,
  ],
  someGreen: [
    '有些資料夾是綠幕，有些不是。',
    'Some folders have a green screen, others do not.',
  ],
  foundGreen: [
    '偵測到綠幕。需要透明背景的話，可以開啟去除綠幕。',
    'There is a green screen. Switch Remove green screen on for a transparent background.',
  ],
  leftovers: ['清除沒去掉的地方', 'Clear what is left'],
  addSpot: ['點選清除', 'Clear spot'],
  addSpotHint: [
    '點一下沒去掉的小塊，前後的張會一起清掉',
    'Click a small spot that is left to clear it, also in the frames around it',
  ],
  addBrush: ['筆刷', 'Brush'],
  addBrushHint: [
    '用手塗掉這一張裡點選抓不準的地方',
    'Paint over what a click cannot catch in this frame',
  ],
  eraseBrush: ['復原筆刷', 'Restore brush'],
  eraseBrushHint: ['把筆刷塗過頭的地方擦回來', 'Bring back what was painted too far'],
  tolerance: ['顏色範圍', 'Color range'],
  toleranceHint: [
    '數字越大，和點到的顏色差越多也會清掉',
    'A higher number also clears colors that differ more from the one you clicked',
  ],
  addMissed: ['補點漏掉的張', 'Add missed frame'],
  skipFrame: ['這一張不清', 'Skip this frame'],
  onlyFrame: ['只清這一張', 'This frame only'],
  brushSize: ['筆刷大小', 'Brush size'],
  brushSizeHint: ['佔整個畫面寬度的多少', 'Share of the width of the picture'],
  undoStroke: ['退一筆', 'Undo stroke'],
  undoStrokeHint: [
    '拿掉這一張最後塗的一筆（Ctrl+Z）',
    'Take back the last stroke in this frame (Ctrl+Z)',
  ],
  keyedHint: [
    '手臂和身體之間的白塊之類，先用點選清除，前後的張會一起清掉。抓不準的地方再用筆刷一張一張塗。',
    'For something like a white spot between arm and body, use Clear spot first, which also clears it in the frames around it. Paint over the rest with the brush, frame by frame.',
  ],
  unkeyedHint: [
    '沒有開啟去除綠幕時，點到和塗到的地方會變成背景的顏色。',
    'While Remove green screen is off, what you click or paint gets the color of the background.',
  ],
  spotHint: [
    '點一下沒去掉的小塊，前後的張會一起找。按 Esc 取消。',
    'Click a small spot that is left. The frames around it are searched, too. Esc cancels.',
  ],
  missedHint: [
    '換到漏掉的張，再點一下同一塊。按 Esc 取消。',
    'Go to the frame that was missed and click the same spot. Esc cancels.',
  ],
  brushHint: [
    '在畫面上拖曳，塗掉不要的地方。只影響這一張，按 Esc 結束。放大後按住滑鼠中鍵可以移動畫面。',
    'Paint over what you do not want. Counts for this frame only. Esc ends it. Drag with the middle mouse button to move an enlarged picture.',
  ],
  eraserHint: [
    '在塗過頭的地方拖曳，把畫面擦回來。只影響這一張，按 Esc 結束。放大後按住滑鼠中鍵可以移動畫面。',
    'Drag over what was painted too far. Counts for this frame only. Esc ends it. Drag with the middle mouse button to move an enlarged picture.',
  ],
  checking: ['檢查中…', 'Checking…'],
  searching: [
    '正在前後的張裡找同一塊…',
    'Looking for the same spot in the frames around it…',
  ],
  tooLarge: [
    '選到的範圍太大，沒有清除。這個功能只清小塊，大塊的請到「修補」用方形或橢圓形蓋住。',
    'This area is too large and was not cleared. Clear spot is for small ones. Cover large ones with a rectangle or an ellipse under Patches.',
  ],
  noSpot: [
    '這裡找不到可以清除的小塊，請再點一次。',
    'There is no spot to clear here. Click again.',
  ],
  noSimilarSpot: [
    '這裡沒有顏色相近的小塊。顏色不同的請按「點選清除」另外加一塊。',
    'There is no spot of a similar color here. Press Clear spot to add one of another color.',
  ],
  look: ['去背設定', 'Settings'],
  reset: ['恢復預設', 'Reset'],
  watermarks: [
    '清除左上角和右下角的浮水印',
    'Remove watermarks in the top left and bottom right corners',
  ],
  pixels: ['像素', 'px'],
  percent: ['%', '%'],
  shrink: ['邊緣內縮', 'Shrink edge'],
  shrinkHint: [
    '輪廓殘留一圈雜邊時調高。太高會吃掉細的頭髮。',
    'Raise it when a rim is left around the outline. Too much eats thin hair.',
  ],
  feather: ['邊緣柔化', 'Soften edge'],
  featherHint: ['讓輪廓變模糊，減少鋸齒。', 'Blurs the outline, so it looks less jagged.'],
  clear: ['清除殘留', 'Clear leftovers'],
  clearHint: [
    '背景還有淡淡的髒點或薄霧時調高。',
    'Raise it when faint spots or haze are left in the background.',
  ],
  solid: ['補實角色', 'Fill character'],
  solidHint: [
    '角色身上變成半透明時調高。',
    'Raise it when parts of the character turn see-through.',
  ],
  despill: ['去綠邊範圍', 'Green edge depth'],
  despillHint: [
    '輪廓內側泛綠時調高，邊緣顏色不對時調低。',
    'Raise it when the edge looks green, lower it when its colors look wrong.',
  ],

  // what fades in or out
  fades: ['淡入物品', 'Fading items'],
  addFade: ['＋ 淡入物品', '+ Fading item'],
  addFadeHint: [
    '先移到物品出現前的最後一張，再按這裡',
    'First go to the last frame before the item appears, then press this',
  ],
  fadesHint: [
    '物品慢慢出現在綠幕前時，半透明的地方會混到綠色。選好出現前和完全實心的兩張，就會用實心時的顏色去背。物品淡入時要固定不動。',
    'An item that slowly appears over the green screen mixes with the green. Choose the frame before it appears and the first solid one, and it is cut out in its solid colors. It must not move while it fades.',
  ],
  fadeKind: ['淡入或淡出', 'In or out'],
  fadeIn: ['淡入', 'Fades in'],
  fadeOut: ['淡出', 'Fades out'],
  beforeFadeIn: ['出現前的最後一張', 'Last frame without it'],
  afterFadeIn: ['完全實心的第一張', 'First solid frame'],
  beforeFadeOut: ['完全實心的最後一張', 'Last solid frame'],
  afterFadeOut: ['消失後的第一張', 'First frame without it'],
  useThis: ['用這一張', 'Use this one'],
  fadeNeedsEnd: [
    (end) => `移到「${end}」，再按它的「用這一張」。`,
    (end) => `Go to the "${end}" and press its "Use this one".`,
  ],
  fadeWrongOrder: [
    '第二張要在第一張後面。',
    'The second frame has to come after the first.',
  ],
  fadeUnused: ['影片沒有用到這些圖片。', 'The video does not use these frames.'],

  // making the video
  rateBefore: ['每秒', ''],
  rateAfter: ['張', 'frames per second'],
  fileName: ['檔名', 'File name'],
  usualName: ['組合影片', 'Combined video'],
  withRecord: ['把編輯紀錄存進影片', 'Save the project in the video'],
  withRecordHint: [
    '之後把影片拖進這個網頁，就能繼續編輯。紀錄裡有設定，還有資料夾和圖片的名稱，沒有圖片。影片要給別人，又不想讓人看到這些名稱時，請關掉。',
    'Drop the video on this page later to go on editing. The project holds the settings and the names of the folders and pictures, but no pictures. Switch it off when others should not see these names.',
  ],
  export: ['輸出影片', 'Export video'],
  cancel: ['取消', 'Cancel'],
  saveAgain: ['再存一次', 'Save again'],
  willKey: [
    '會去除綠幕，輸出透明背景的 WebM。',
    'Removes the green screen and makes a transparent WebM.',
  ],
  willKeep: ['會保留背景，輸出 MP4。', 'Keeps the background and makes an MP4.'],
  noFolders: ['還沒有加入資料夾。', 'No folders are added yet.'],
  wrongFolder: [
    '有資料夾的張數或圖片大小不對，請到「組合影片」修改。',
    'The frames or the picture size of a folder are wrong. Correct them under Combine.',
  ],
  blockedFolder: [
    '有資料夾不是綠幕，請到「去背」處理。',
    'A folder has no green screen. See Background.',
  ],
  badRate: ['每秒的張數要在 1 到 60 之間。', 'Use 1 to 60 frames per second.'],
  preparing: ['準備中…', 'Preparing…'],
  exporting: [
    (done, total) => `輸出中… ${done} / ${total} 張`,
    (done, total) => `Exporting… frame ${done} / ${total}`,
  ],
  saving: ['快好了，正在存檔…', 'Almost done, saving…'],
  exported: [
    '完成，影片存到瀏覽器的下載資料夾。',
    'Done. The video is in the download folder of the browser. ',
  ],
  cancelled: ['已取消。', 'Cancelled.'],
  fileGone: [
    (file) => `讀不到「${file}」，檔案可能被移走或改過了。請重新加入資料夾。`,
    (file) => `"${file}" cannot be read. It may have been moved or changed. Add the folder again.`,
  ],

  // the preview
  preview: ['預覽', 'Preview'],
  views: ['看哪一種畫面', 'Picture to show'],
  result: ['去背結果', 'Result'],
  original: ['原圖', 'Original'],
  backdrops: ['預覽的背景', 'Backdrop'],
  checkered: ['透明格子', 'Checkered'],
  black: ['黑色', 'Black'],
  white: ['白色', 'White'],
  gray: ['灰色', 'Gray'],
  red: ['紅色', 'Red'],
  blue: ['藍色', 'Blue'],
  zoomHint: ['滾輪放大，拖曳移動', 'Zoom with the wheel, drag to move'],
  zoom: ['預覽大小', 'Zoom'],
  fit: ['符合視窗', 'Fit window'],
  empty: ['把一個或多個 PNG 資料夾拖到這裡', 'Drop one or more folders of PNG files here'],
  places: ['修補的位置', 'Places of the patches'],
  earlier: ['上一張', 'Previous frame'],
  later: ['下一張', 'Next frame'],
  play: ['播放', 'Play'],
  pause: ['暫停', 'Pause'],
  space: ['空白鍵', 'Space'],
  frameInFolder: [
    (folder, number, total) => `${folder}：第 ${number} / ${total} 張`,
    (folder, number, total) => `${folder}: frame ${number} / ${total}`,
  ],
  unusedFrame: ['影片沒有用到這張', 'Not used in the video'],
  frameInVideo: [
    (number, total) => `全片第 ${number} / ${total} 張`,
    (number, total) => `Video: frame ${number} / ${total}`,
  ],
  playsOriginal: [
    '（播放時顯示原圖，暫停時顯示去背結果）',
    ' (the original while playing, the result when paused)',
  ],
  keying: ['去背中…', 'Removing the background…'],
  clearing: ['清除中…', 'Clearing…'],
  cleared: ['清除結果', 'Cleared'],

  // the timeline
  timeline: ['時間軸', 'Timeline'],
  position: ['目前的張數', 'Current frame'],
  seconds: [(seconds) => `${seconds} 秒`, (seconds) => `${seconds} s`],
  folderWithFrames: [
    (folder, frames) => `${folder}（${frames} 張）`,
    (folder, frames) => `${folder} (${count(frames, 'frame')})`,
  ],

  // records
  recordsTitle: ['編輯紀錄', 'Projects'],
  close: ['關閉', 'Close'],
  recordsHint: [
    '每支影片的設定都會自動儲存。圖片沒有複製，所以請保留原本的資料夾。也可以把輸出過的影片拖進網頁，打開裡面的紀錄。',
    'The settings of each video are saved automatically. The pictures are not copied, so keep their folders. You can also drop an exported video on the page to open the project in it.',
  ],
  noRecords: [
    '還沒有紀錄。加入資料夾後就會自動儲存。',
    'There are no projects yet. They are saved automatically once you add folders.',
  ],
  openVideo: ['從影片打開…', 'Open from video…'],
  newVideo: ['開始新影片', 'New video'],
  saved: ['已自動儲存', 'Saved'],
  notSaved: [(problem) => `沒有儲存：${problem}`, (problem) => `Not saved: ${problem}`],
  current: ['正在編輯', 'Open now'],
  listSeparator: ['，', ', '],
  foldersOf: [(folders) => `${folders} 個資料夾`, (folders) => count(folders, 'folder')],
  framesOf: [(frames) => `${frames} 張`, (frames) => count(frames, 'frame')],
  open: ['打開', 'Open'],
  openOf: [(name) => `打開 ${name}`, (name) => `Open ${name}`],
  deleteAgain: ['再按一次刪除', 'Press again to delete'],
  readingVideo: ['正在讀取影片…', 'Reading the video…'],
  reopenOf: [(name) => `打開「${name}」`, (name) => `Open "${name}"`],
  reopenHint: [
    '需要先找回這些資料夾。可以一次把它們都拖進來，也可以選它們的上一層資料夾。',
    'These folders have to be found first. You can drop them all at once, or choose their parent folder.',
  ],
  noMissingFolder: [
    '這裡面沒有缺少的資料夾。名稱要和上次一樣。',
    'None of the missing folders is in it. Their names have to be the same as before.',
  ],
  folderState: [(folder, state) => `${folder}：${state}`, (folder, state) => `${folder}: ${state}`],
  found: ['找到了', 'found'],
  needsPermission: ['等你同意讀取', 'waits for your permission'],
  chooseAgain: ['請重新選一次', 'choose it again'],
  skipFolders: ['略過缺少的', 'Skip missing'],
  chooseFolder: ['選資料夾…', 'Choose folder…'],
  allowFolders: ['同意讀取', 'Allow reading'],
};

const ATTRIBUTES = { title: 'title', label: 'aria-label', placeholder: 'placeholder' };

/** The text with this name, such as "play" or "shapes.brush", in the language of the page. */
export function say(name, ...values) {
  const languages = name.split('.').reduce((texts, key) => texts[key], TEXTS);
  const text = languages[LANGUAGES.indexOf(document.documentElement.lang)];
  return typeof text === 'function' ? text(...values) : text;
}

/** Puts the texts into `root` that its elements name. */
export function fillTexts(root = document) {
  for (const element of root.querySelectorAll('[data-text]')) {
    element.textContent = say(element.dataset.text);
  }
  for (const [key, attribute] of Object.entries(ATTRIBUTES)) {
    for (const element of root.querySelectorAll(`[data-${key}]`)) {
      element.setAttribute(attribute, say(element.dataset[key]));
    }
  }
}
