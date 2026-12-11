/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The OBS script behind the clip hotkey: OBS hears its hotkeys while a game has focus, which a web page
// can't. OBS's Lua has no HTTP, so a press points a hidden browser source, OBS's own Chromium, at the link.

const luaString = (text: string) => `"${text.replace(/[\\"]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n")}"`;

/** `name` is the hotkey's name in OBS Settings → Hotkeys; `about` is shown under Tools → Scripts. */
export function obsHotkeyScript(link: string, words: { name: string; about: string; field: string; noBrowser: string }): string {
  return `-- plan.video clip hotkey for OBS (Tools > Scripts > +). Set its key in Settings > Hotkeys.
obs = obslua

local DEFAULT_LINK = ${luaString(link)}
local link = DEFAULT_LINK
local hotkey = obs.OBS_INVALID_HOTKEY_ID
local opener = nil
local presses = 0

function script_description()
  return ${luaString(words.about)}
end

function script_properties()
  local props = obs.obs_properties_create()
  obs.obs_properties_add_text(props, "link", ${luaString(words.field)}, obs.OBS_TEXT_DEFAULT)
  return props
end

function script_defaults(settings)
  obs.obs_data_set_default_string(settings, "link", DEFAULT_LINK)
end

function script_update(settings)
  link = obs.obs_data_get_string(settings, "link")
end

local function open_link(url)
  local settings = obs.obs_data_create()
  obs.obs_data_set_string(settings, "url", url)
  obs.obs_source_update(opener, settings)
  obs.obs_data_release(settings)
end

local function clip(pressed)
  if not pressed or link == "" or opener == nil then return end
  presses = presses + 1
  open_link(link .. "?at=" .. os.time() .. "-" .. presses)
end

function script_load(settings)
  -- Made here, on OBS's main thread: on macOS the first browser source starts OBS's Chromium on the thread that makes it.
  local blank = obs.obs_data_create()
  obs.obs_data_set_int(blank, "width", 16)
  obs.obs_data_set_int(blank, "height", 16)
  opener = obs.obs_source_create_private("browser_source", "plan.video clip", blank)
  obs.obs_data_release(blank)
  if opener == nil then obs.script_log(obs.LOG_WARNING, ${luaString(words.noBrowser)}) end
  hotkey = obs.obs_hotkey_register_frontend("plan_video_clip", ${luaString(words.name)}, clip)
  local saved = obs.obs_data_get_array(settings, "plan_video_clip")
  obs.obs_hotkey_load(hotkey, saved)
  obs.obs_data_array_release(saved)
end

function script_save(settings)
  local saved = obs.obs_hotkey_save(hotkey)
  obs.obs_data_set_array(settings, "plan_video_clip", saved)
  obs.obs_data_array_release(saved)
end

function script_unload()
  if opener ~= nil then obs.obs_source_release(opener) end
  opener = nil
end
`;
}
