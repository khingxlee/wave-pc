import DATA from './i18n-data.js';

/** Strings that exist only in the desktop app (English; other languages fall back to it). */
const EXTRA = {
  en: {
    nav_folders: 'Folders', sources: 'Music folders', add_folder: 'Add folder', remove: 'Remove', rescan: 'Scan now',
    no_folders: 'No folders yet. Add the folders that hold your music.', scanning_n: 'Scanning… {0} of {1}',
    loading_song: 'Loading…', cant_play: 'This file couldn\u2019t be played', volume: 'Volume',
    menu_reveal: 'Show in File Explorer', menu_trash: 'Move to Recycle Bin', trash_title: 'Move to Recycle Bin?',
    trash_msg: '\u201C{0}\u201D will be moved to the Recycle Bin.', trashed_toast: 'Moved to the Recycle Bin',
    cover_saved_pc: 'Album cover saved to Pictures\\Wave', eq_on: 'On', eq_preamp: 'Bass boost', eq_loud: 'Loudness boost',
    open_player: 'Open player', queue: 'Queue', drop_hint: 'Drop audio files or folders here', playlist_empty: 'This playlist is empty',
    remove_from_playlist: 'Remove from playlist', songs_n: '{0} songs', albums_n: '{0} albums', shortcuts: 'Keyboard shortcuts',
    shortcuts_text: 'Space  play / pause\nLeft / Right  seek\nUp / Down  volume\nN / P  next / previous\nL  lyrics\nA / B  set loop points, C clears\nCtrl+F  search\nEsc  close',
    help_text_pc: '• Click a song to play it. Click the bar at the bottom to open the player.\n• Pitch and Tempo change the sound. The mark in the middle is the original.\n• A and B loop a part of the song.\n• The lyrics button opens full-screen lyrics.\n• Right-click a song for more actions.\n• Add your music folders under Folders, then press Scan now.',
    no_lyrics_load: 'Loading lyrics…', language_auto: 'System default', lyr_translated: 'Translated', file_menu: 'File',
    backup_export_hint: 'Saves playlists and per-song tempo and pitch', open_failed: 'Couldn\u2019t open that file',
    sources_sub: 'Wave looks for music in these folders', restore: 'Restore', version_x: 'Version {0}'
  }
};

let lang = 'en';
export const LANGS = [['auto', null], ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['ar', 'العربية']];

export function setLang(code) {
  if (code === 'auto' || !DATA[code]) code = (navigator.language || 'en').slice(0, 2).toLowerCase();
  lang = DATA[code] ? code : 'en';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  return lang;
}
export const currentLang = () => lang;

export function t(key, ...args) {
  let s = (DATA[lang] && DATA[lang][key]) ?? (EXTRA[lang] && EXTRA[lang][key]) ?? DATA.en[key] ?? EXTRA.en[key] ?? key;
  args.forEach((a, i) => { s = s.split('{' + i + '}').join(String(a)); });
  return s;
}
