"""What the tool says to a person, in both languages."""

import json
import os
from pathlib import Path

LANGUAGES = ("zh-Hant", "en")
# What was chosen on the page of combine-video.bat. A new version of the tool does not cover it.
SETTINGS = Path(__file__).resolve().parent.parent / "settings.json"

# Each text in the order of LANGUAGES.
TEXTS = {
    # files and pictures
    "list_unreadable": (
        "讀不到圖片的清單，請再試一次。",
        "The list of pictures cannot be read. Try again.",
    ),
    "no_pictures": ("沒有選到圖片。", "No pictures are chosen."),
    "picture_gone": (
        "讀不到圖片「{name}」，檔案可能壞掉或被移走了。",
        'The picture "{name}" cannot be read. It may be damaged or moved.',
    ),
    "picture_damaged": (
        "讀不到圖片「{name}」，檔案可能壞掉了。",
        'The picture "{name}" cannot be read. It may be damaged.',
    ),
    "other_size": (
        "圖片大小不一樣：「{name}」是 {size}，第一張「{first}」是 {first_size}。",
        'The pictures differ in size: "{name}" is {size}, and the first one, "{first}", is {first_size}.',
    ),
    "other_size_in": (
        "圖片大小不一樣：「{folder}」的「{name}」是 {size}，第一張是 {first_size}。",
        'The pictures differ in size: "{name}" in "{folder}" is {size}, and the first one is {first_size}.',
    ),
    "video_unreadable": (
        "讀不到這個影片，檔案可能壞掉，或不是影片檔。",
        "This video cannot be read. It may be damaged, or not a video.",
    ),
    "file_missing": (
        "找不到這個檔案。檔名裡如果有 & 之類的符號，請先改名再試。",
        "This file cannot be found. If its name has a character such as &, rename it and try again.",
    ),
    "not_a_video": (
        "這不是影片檔。支援 .mp4、.webm、.mov、.mkv、.avi、.m4v。",
        "This is not a video. The tool takes .mp4, .webm, .mov, .mkv, .avi and .m4v.",
    ),
    "empty_video": ("影片裡沒有畫面。", "The video has no frames."),
    "save_failed": (
        "存檔失敗。請確認磁碟還有空間，而且存檔的資料夾可以寫入。",
        "Could not save the file. Check that the disk has space and that the folder can be written to.",
    ),
    # removing the background
    "video_not_green": (
        "背景不是單純的綠色，無法去背。請用純綠色背景重新產生影片。（量到的背景顏色：{color}）",
        "The background is not plain green, so it cannot be removed. Make the video again with a "
        "pure green background. (Color found: {color})",
    ),
    "pictures_not_green": (
        "背景不是單純的綠色，無法去背。請用純綠色背景重新產生圖片。（量到的背景顏色：{color}）",
        "The background is not plain green, so it cannot be removed. Make the pictures again with a "
        "pure green background. (Color found: {color})",
    ),
    "folder_not_green": (
        "「{folder}」的背景不是單純的綠色，無法去背。請關閉去除綠幕，或換成綠幕圖片。",
        'The background of "{folder}" is not plain green, so it cannot be removed. Switch Remove '
        "green screen off, or use green-screen pictures.",
    ),
    "look_unreadable": (
        "讀不到去背的設定，請再試一次。",
        "The settings for the background cannot be read. Try again.",
    ),
    "leaves_crop": (
        "第 {seconds} 秒起，角色超出範圍的{side}邊，超出的部分會被切掉。",
        "From second {seconds}, the character reaches over the {side} edge. That part is cut off.",
    ),
    "left": ("左", "left"),
    "right": ("右", "right"),
    "top": ("上", "top"),
    "bottom": ("下", "bottom"),
    "nothing_fades": (
        "找不到淡入或淡出的物品。請檢查「淡入物品」選的兩張圖片：一張完全沒有物品，一張物品完全實心。",
        "Nothing was found that fades in or out. Check the two pictures chosen for it: one without "
        "the item, and one where all of it is solid.",
    ),
    "greenish_character": (
        "角色身上有偏綠的顏色，那些地方可能變成半透明，請檢查一下。",
        "The character has greenish parts, which may have turned see-through. Please check them.",
    ),
    "greenish_picture": (
        "畫面裡有偏綠的東西，那些地方可能變成半透明，請檢查一下。",
        "There are greenish parts in the picture, which may have turned see-through. Please check them.",
    ),
    # characters
    "characters_damaged": (
        "{file} 的內容壞了，請用記事本修好。也可以刪掉它重新開始，但自己新增的角色要再量一次。",
        "{file} is damaged. Repair it with a text editor. You can also delete it and start again, "
        "but then the characters that you added have to be measured again.",
    ),
    "characters_not_saved": (
        "記不住角色的大小和位置，請確認工具的資料夾可以寫入。（{error}）",
        "The size and place of the character could not be saved. Check that the folder of the tool "
        "can be written to. ({error})",
    ),
    "other_shape": (
        "這裡的畫面是 {size}，但「{character}」用的是 {known_size}，長寬比例不同，人物大小會對不起來。\n"
        "請用相同比例重新產生，或把它當成新角色去背，再到桌寵設定裡的「對齊動作」調整。",
        'This is {size}, but "{character}" uses {known_size}. The aspect ratio differs, so the '
        "character would not have the same size.\nMake it again with the same aspect ratio, or treat "
        "it as a new character and adjust it under Alignment in the settings of desk-pet.",
    ),
    "no_character": ("綠色背景裡找不到角色。", "There is no character in front of the green background."),
    "empty_name": ("角色名稱不能是空的。", "The character needs a name."),
    # remove-green.bat
    "title": ("綠幕影片去背工具", "Green screen tool"),
    "drop_videos": (
        "把影片拖進這個視窗，然後按 Enter：",
        "Drag the videos into this window, then press Enter:",
    ),
    "no_videos": ("沒有收到影片。", "There are no videos."),
    "which_character": ("這是哪個角色的影片？", "Which character is in these videos?"),
    "new_character": ("新角色", "New character"),
    "type_number": ("輸入數字後按 Enter：", "Type the number and press Enter: "),
    "no_such_choice": ("沒有這個選項，請再輸入一次。", "There is no such number. Try again."),
    "first_video": (
        "新角色的第一支影片請用「待機」。大小和腳底位置會依這支決定，以後的動作都沿用。",
        "The first video of a new character should show it standing still. The size and the place of "
        "the feet are measured there and used for all later videos.",
    ),
    "character_name": ("角色名稱：", "Name of the character: "),
    "bad_name": (
        "請輸入名稱，而且不能和現有的角色相同。",
        "Type a name that no other character has.",
    ),
    "shrink": (
        "邊緣要往內縮幾格像素？0 到 {most}，直接按 Enter 是 0：",
        "By how many pixels should the edge shrink? 0 to {most}, or just press Enter for 0: ",
    ),
    "bad_number": ("請輸入範圍內的數字。", "Type a number in this range."),
    "measuring": ("量角色的位置… 第 {frame} 格", "Measuring the character… frame {frame}"),
    "converting": ("去背中… 第 {frame} 格", "Removing the background… frame {frame}"),
    "warning": ("注意：{text}", "Note: {text}"),
    "done": ("完成，共 {frames} 格，花了 {seconds} 秒。", "Done: {frames} frames in {seconds} seconds."),
    "file": ("檔案：{path}", "File: {path}"),
    "failed": ("沒有完成：{problem}", "Not finished: {problem}"),
    "remembered": (
        "已記住「{character}」的大小和位置，下次直接選這個角色。",
        'The size and place of "{character}" are saved. Choose this character next time.',
    ),
    "all_done": (
        "全部結束：成功 {good} 支，失敗 {bad} 支。",
        "All done. Finished: {good}, failed: {bad}.",
    ),
    "cancelled": ("已取消。", "Cancelled."),
    "crashed": (
        "工具出錯了。請把上面的文字截圖給 Claude。",
        "Something went wrong in the tool. Send Claude a screenshot of the text above.",
    ),
    # combine-video.bat
    "crashed_on_page": (
        "工具出錯了。請把黑色視窗裡的文字截圖給 Claude。",
        "Something went wrong in the tool. Send Claude a screenshot of the text in the black window.",
    ),
    "incomplete": (
        "網頁送來的資料不完整，請再試一次。",
        "The page did not send everything. Try again.",
    ),
    "busy": (
        "另一部影片還在輸出，請等它完成。",
        "Another video is still being made. Wait until it is done.",
    ),
    "no_record": (
        "這支影片裡沒有編輯紀錄。只有用 PNG Video Editor 輸出，而且有存進紀錄的影片才能打開。",
        "This video has no project in it. Only videos made with the PNG Video Editor can be opened, "
        "and only when their project was saved in them.",
    ),
    "record_not_saved": (
        "編輯紀錄存不進去。請確認磁碟還有空間，而且工具的資料夾可以寫入。",
        "The project could not be saved. Check that the disk has space and that the folder of the "
        "tool can be written to.",
    ),
    "record_unreadable": (
        "讀不到這份紀錄，檔案可能壞掉或被刪掉了。",
        "This project cannot be read. It may be damaged or deleted.",
    ),
    "record_not_deleted": (
        "刪不掉這份紀錄，請再試一次。",
        "This project could not be deleted. Try again.",
    ),
    "opened_video_unreadable": (
        "讀不到這支影片。請確認磁碟還有空間，再試一次。",
        "This video cannot be read. Check that the disk has space and try again.",
    ),
    "language_not_saved": (
        "記不住選好的語言，下次要再選一次。請確認工具的資料夾可以寫入。",
        "The language could not be saved, so you have to choose it again next time. Check that the "
        "folder of the tool can be written to.",
    ),
    "already_open": (
        "另一個 PNG Video Editor 還開著，所以這次的網址不一樣。\n"
        "打開以前的編輯紀錄時，可能要重新選資料夾。建議只留一個視窗。",
        "Another PNG Video Editor is still open, so the address differs this time.\n"
        "You may have to choose the folders again when you open a project. It is best to keep only "
        "one window.",
    ),
    "page_open": (
        "網頁已經在瀏覽器打開。沒有出現的話，請自己打開這個網址：\n{address}",
        "The page is open in your browser. If it is not there, open this address yourself:\n{address}",
    ),
    "keep_window": (
        "使用時請不要關閉這個視窗。用完按右上角的 X 關掉就好。",
        "Keep this window open while you use the page. When you are done, close it with the X at the "
        "top right.",
    ),
    "ended": ("已結束。", "Ended."),
    # updating
    "update_checking": ("檢查更新中…", "Looking for an update…"),
    "updated": ("已更新到最新版。", "Updated to the newest version."),
    "update_none": ("已經是最新版。", "This is the newest version."),
    "update_offline": (
        "無法連線到 GitHub，這次先開啟目前的版本。",
        "GitHub cannot be reached. The version that is here opens this time.",
    ),
    "update_in_use": (
        "工具還在使用中，這次不更新。全部關掉後再打開就會更新。",
        "The tool is still in use, so it is not updated this time. Close it everywhere and open it "
        "again to update.",
    ),
    "update_trial": (
        "這是試用版，對應的 PR 合併或關閉後才會自動更新。",
        "This is a trial version. It updates itself once its pull request is merged or closed.",
    ),
    "update_needs_all": (
        "新版需要更新附帶的 Python 或 FFmpeg，不能自動更新，請重新下載完整的 zip：\n"
        "https://github.com/Blex01000001/png-green-screen-tool/releases/latest\n"
        "這次先開啟目前的版本。",
        "The new version needs another Python or FFmpeg, so download the complete zip again:\n"
        "https://github.com/Blex01000001/png-green-screen-tool/releases/latest\n"
        "The version that is here opens this time.",
    ),
    "update_git": (
        "這個資料夾是用 Git 下載的，不會自動更新，請用 git pull。",
        "This folder was made with Git, so it does not update itself. Use git pull.",
    ),
    "update_failed": (
        "更新失敗，這次先開啟目前的版本。",
        "The update failed. The version that is here opens this time.",
    ),
}

_language = LANGUAGES[0]


def say(key, **values):
    """A text in the language in use."""
    return TEXTS[key][LANGUAGES.index(_language)].format(**values)


def language():
    return _language


def use_language(language):
    global _language
    if language not in LANGUAGES:
        raise ValueError("unknown language")
    _language = language


def use_chosen_language():
    """The language that was chosen on the page, or else that of Windows."""
    try:
        use_language(json.loads(SETTINGS.read_text("utf-8"))["language"])
    except (OSError, ValueError, KeyError, TypeError):
        use_language(system_language())


def save_language():
    partial = SETTINGS.with_name(SETTINGS.name + ".part")
    partial.write_text(json.dumps({"language": _language}) + "\n", "utf-8")
    partial.replace(SETTINGS)


def system_language():
    if os.name == "nt":
        import ctypes

        # The lower ten bits are the language without its region. 4 is Chinese.
        is_chinese = ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3FF == 4
    else:
        names = (os.environ.get(name) for name in ("LC_ALL", "LC_MESSAGES", "LANG"))
        is_chinese = next(filter(None, names), "").lower().startswith("zh")
    return "zh-Hant" if is_chinese else "en"
