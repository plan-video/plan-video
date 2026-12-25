/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Keeps the editor icon's API and box size, so a screen can switch to it
// without anything moving. Brand marks have no stand-in.

import { Dynamic } from "solid-js/web";
import { Show, type Component, type JSX } from "solid-js";
import ActivityLucide from "lucide-solid/icons/activity";
import ArrowUpLucide from "lucide-solid/icons/arrow-up";
import BellLucide from "lucide-solid/icons/bell";
import BoldLucide from "lucide-solid/icons/letter-b";
import CameraLucide from "lucide-solid/icons/camera";
import CircleCheckLucide from "lucide-solid/icons/circle-check";
import ClapperboardLucide from "lucide-solid/icons/clapperboard";
import CloudLucide from "lucide-solid/icons/cloud";
import CopyLucide from "lucide-solid/icons/copy";
import CropLucide from "lucide-solid/icons/crop";
import DownloadLucide from "lucide-solid/icons/download";
import EllipsisLucide from "lucide-solid/icons/ellipsis";
import EraserLucide from "lucide-solid/icons/eraser";
import ExternalLinkLucide from "lucide-solid/icons/external-link";
import EyeLucide from "lucide-solid/icons/eye";
import EyeOffLucide from "lucide-solid/icons/eye-off";
import FileTextLucide from "lucide-solid/icons/file-text";
import FlipHorizontalLucide from "lucide-solid/icons/carets-to-axis-dashed-vertical";
import FlipVerticalLucide from "lucide-solid/icons/carets-to-axis-dashed-horizontal";
import FolderLucide from "lucide-solid/icons/folder";
import GlobeLucide from "lucide-solid/icons/globe";
import HashLucide from "lucide-solid/icons/hash";
import ImageLucide from "lucide-solid/icons/image";
import ImagesLucide from "lucide-solid/icons/images";
import ItalicLucide from "lucide-solid/icons/italic";
import KeyboardLucide from "lucide-solid/icons/keyboard";
import LaptopLucide from "lucide-solid/icons/laptop";
import LayoutGridLucide from "lucide-solid/icons/layout-grid";
import ListLucide from "lucide-solid/icons/list";
import LoaderCircleLucide from "lucide-solid/icons/loader-circle";
import MicLucide from "lucide-solid/icons/mic";
import MailLucide from "lucide-solid/icons/mail";
import Maximize2Lucide from "lucide-solid/icons/maximize-2";
import MessageCircleLucide from "lucide-solid/icons/message-circle";
import PauseLucide from "lucide-solid/icons/pause";
import PlayLucide from "lucide-solid/icons/play";
import RepeatLucide from "lucide-solid/icons/repeat";
import RepeatOffLucide from "lucide-solid/icons/repeat-off";
import RotateCcwLucide from "lucide-solid/icons/rotate-ccw-square";
import RotateCwLucide from "lucide-solid/icons/rotate-cw-square";
import ScanFaceLucide from "lucide-solid/icons/scan-face";
import ScissorsLucide from "lucide-solid/icons/scissors";
import SignatureLucide from "lucide-solid/icons/signature";
import SmilePlusLucide from "lucide-solid/icons/face-slightly-smiling-plus";
import SquareTerminalLucide from "lucide-solid/icons/square-terminal";
import GripVerticalLucide from "lucide-solid/icons/grip-vertical";
import ShuffleLucide from "lucide-solid/icons/shuffle";
import StarLucide from "lucide-solid/icons/star";
import TvMinimalPlayLucide from "lucide-solid/icons/tv-minimal-play";
import TriangleAlertLucide from "lucide-solid/icons/triangle-exclamation-point";
import TypeLucide from "lucide-solid/icons/type";
import SendLucide from "lucide-solid/icons/send";
import UploadLucide from "lucide-solid/icons/upload";
import VideoLucide from "lucide-solid/icons/video";
import Volume2Lucide from "lucide-solid/icons/volume-2";
import VolumeXLucide from "lucide-solid/icons/volume-x";

import { Icon as EditorIcon } from "@/components/ui/icon";
import { cx } from "@/lib/cva";

import { PlaneIcon, type PlaneIconName } from "./plane-icons";

type Glyph = Component<JSX.SvgSVGAttributes<SVGSVGElement>>;

const PLANE: Record<string, PlaneIconName> = {
  "ai-mcp-cli": "ai",
  analytics: "analytics",
  billing: "credit-card",
  calendar: "calendar",
  "chevron-down": "chevron-down",
  "chevron-left": "chevron-left",
  "chevron-right": "chevron-right",
  clock: "clock",
  "close-remove": "close",
  "close-remove-small": "close",
  "confirm-check": "check",
  "project-file": "project",
  help: "help",
  home: "home",
  info: "info",
  layers: "layers",
  link: "link",
  "plus-add": "plus",
  "plus-add-small": "plus",
  search: "search",
  settings: "settings",
  trash: "trash",
  upgrade: "upgrade",
  user: "user-circle",
  vault: "lock",
};

const LUCIDE: Record<string, Glyph> = {
  "alert-warning": TriangleAlertLucide,
  "grip-vertical": GripVerticalLucide,
  shuffle: ShuffleLucide,
  "all-media-types": ImagesLucide,
  "arrow-top": ArrowUpLucide,
  "ask-chat": MessageCircleLucide,
  bell: BellLucide,
  bold: BoldLucide,
  channel: TvMinimalPlayLucide,
  "circle-check": CircleCheckLucide,
  clipboard: CopyLucide,
  cloud: CloudLucide,
  "controls-export-current-frame-camera": CameraLucide,
  crop: CropLucide,
  "dapi-cli": SquareTerminalLucide,
  document: FileTextLucide,
  eraser: EraserLucide,
  download: DownloadLucide,
  "edit-video": ClapperboardLucide,
  email: MailLucide,
  emoji: SmilePlusLucide,
  "external-link": ExternalLinkLucide,
  "eye-on": EyeLucide,
  "eye-off": EyeOffLucide,
  expand: Maximize2Lucide,
  favorite: StarLucide,
  favorited: StarLucide,
  "flip-horizontal": FlipHorizontalLucide,
  "flip-vertical": FlipVerticalLucide,
  globe: GlobeLucide,
  hashtag: HashLucide,
  image: ImageLucide,
  italic: ItalicLucide,
  "keyboard-shortcut": KeyboardLucide,
  list: ListLucide,
  loop: RepeatLucide,
  "mac-device": LaptopLucide,
  mic: MicLucide,
  "more-three-dots-small-horizontal": EllipsisLucide,
  motion: ActivityLucide,
  "navigation.folder": FolderLucide,
  "no-loop": RepeatOffLucide,
  pause: PauseLucide,
  play: PlayLucide,
  "rotate-left": RotateCcwLucide,
  "rotate-right": RotateCwLucide,
  "scan-face": ScanFaceLucide,
  scissors: ScissorsLucide,
  send: SendLucide,
  "tv-play": TvMinimalPlayLucide,
  signature: SignatureLucide,
  "spinner-loader": LoaderCircleLucide,
  text: TypeLucide,
  upload: UploadLucide,
  video: VideoLucide,
  "view.grid": LayoutGridLucide,
  volume: Volume2Lucide,
  "volume-off": VolumeXLucide,
};

const FILLED = new Set(["favorited", "play", "pause"]);

// The dashboard's glyphs fill about this much of the box. `text-current` keeps
// parents' `[&_svg]` color rules off the glyph, as they were off the editor's icon.
const GLYPH = "size-[70%] text-current";

export function Icon(props: { name: string; class?: string }) {
  const plane = () => PLANE[props.name];
  const lucide = () => LUCIDE[props.name];

  return (
    <Show when={plane() || lucide()} fallback={<EditorIcon name={props.name} class={props.class} />}>
      <span aria-hidden="true" class={cx("inline-grid size-6 shrink-0 place-items-center", props.class)}>
        <Show
          when={plane()}
          fallback={<Dynamic component={lucide()} class={GLYPH} fill={FILLED.has(props.name) ? "currentColor" : "none"} aria-hidden="true" />}
        >
          {(name) => <PlaneIcon name={name()} class={GLYPH} />}
        </Show>
      </span>
    </Show>
  );
}
