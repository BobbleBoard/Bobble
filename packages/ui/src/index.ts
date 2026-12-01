/**
 * @bobble/ui — Pi Desktop design system, rebuilt strictly FROM the
 * Claude/Codex component spec book (element-extraction/spec-book/). Every
 * component styles exclusively through --pd-* tokens so one component renders
 * faithfully in both flavors; consumers load `@bobble/ui/styles.css` once
 * at the root, after `@bobble/themes/themes.css`.
 */

export type {
  ActivityFile,
  ActivityGroupCardProps,
  ActivityRowProps,
  DiffStatProps,
} from './components/activity.tsx';
export {
  ActivityGroupCard,
  ActivityRow,
  DiffStat,
  RollingNumber,
} from './components/activity.tsx';
export type {
  ActivityChainProps,
  ActivityGroup,
  ActivityStatus,
  ActivityStepData,
  ActivityStepKind,
  ActivityStepProps,
} from './components/activity-chain.tsx';
export {
  ActivityChain,
  ActivityStep,
  activitySummary,
  formatDuration,
  groupedSummary,
  LiveWorkRow,
  noteStepStart,
  plausibleStart,
  STILL_STATUSES,
  statusWord,
  summarizeActivity,
} from './components/activity-chain.tsx';
export type {
  AddMenuEntry,
  ComposerAddMenuProps,
  GenActionDescriptor,
  GenActionHandlers,
  GenActionKey,
} from './components/add-menu.tsx';
export { COMPOSER_GEN_ACTIONS, ComposerAddMenu, selectGenAction } from './components/add-menu.tsx';
export type { ArtifactPanelProps, ArtifactPanelState } from './components/artifact-panel.tsx';
export { ArtifactPanel } from './components/artifact-panel.tsx';
export type {
  ButtonProps,
  ButtonSize,
  ButtonVariant,
  IconButtonProps,
} from './components/button.tsx';
export { Button, buttonClass, IconButton } from './components/button.tsx';
export type {
  TaskChecklistItem,
  TaskChecklistProps,
  TaskChecklistSubagents,
  TaskState,
} from './components/checklist.tsx';
export { TaskChecklist } from './components/checklist.tsx';
export type {
  AttachmentPillProps,
  BadgeProps,
  BadgeTone,
  ChipProps,
  FloatingPillProps,
  KbdProps,
} from './components/chip.tsx';
export { AttachmentPill, Badge, Chip, FloatingPill, Kbd } from './components/chip.tsx';
export type { CodeBlockProps, ProseProps } from './components/code-block.tsx';
export { CodeBlock, Prose } from './components/code-block.tsx';
export type { CommandRunProps } from './components/command-run.tsx';
export { CommandRun } from './components/command-run.tsx';
export type { ComposerProps } from './components/composer.tsx';
export { Composer, ComposerDivider } from './components/composer.tsx';
export type { ContextMenuItemProps } from './components/context-menu.tsx';
export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from './components/context-menu.tsx';
export type { ContextGaugeTooltipProps } from './components/context-tooltip.tsx';
export { ContextGaugeTooltip } from './components/context-tooltip.tsx';
export type {
  CheckboxProps,
  SegmentedControlOption,
  SegmentedControlProps,
  SwitchProps,
} from './components/controls.tsx';
export {
  Checkbox,
  SegmentedControl,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from './components/controls.tsx';
export type {
  CopyButtonProps,
  CopyFeedback,
  UseCopyFeedbackOptions,
} from './components/copy-button.tsx';
export {
  COPY_FEEDBACK_MS,
  CopyButton,
  useCopyFeedback,
  writeClipboardText,
} from './components/copy-button.tsx';
export type {
  CurtainProps,
  DialogContentProps,
  DialogFieldProps,
  DialogSummaryProps,
} from './components/dialog.tsx';
export {
  Curtain,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogField,
  DialogFieldRow,
  DialogFooter,
  DialogHeader,
  DialogSummary,
  DialogTitle,
  DialogTrigger,
} from './components/dialog.tsx';
export type {
  DiffFileData,
  DiffLine,
  DiffLineKind,
  DiffViewProps,
} from './components/diff-view.tsx';
export { DiffView } from './components/diff-view.tsx';
export type {
  DropdownMenuCheckboxItemProps,
  DropdownMenuItemProps,
  DropdownMenuRadioItemProps,
  DropdownMenuSubTriggerProps,
  DropdownMenuSwitchItemProps,
} from './components/dropdown-menu.tsx';
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
  MENU_GAP,
} from './components/dropdown-menu.tsx';
export type { EffortSliderProps } from './components/effort-slider.tsx';
export { EffortSlider, pointerToIndex } from './components/effort-slider.tsx';
export type { FileGlyphProps } from './components/file-glyph.tsx';
export { FileGlyph, fileLabel, LETTERS, layoutLabel, shiftPath } from './components/file-glyph.tsx';
export type { FileDropZoneProps } from './components/file-input.tsx';
export { FileDropZone } from './components/file-input.tsx';
export type { FileFamily, FileType } from './components/file-type.ts';
export { extensionOf as fileExtensionOf, fileTypeOf } from './components/file-type.ts';
export { FileTypeGlyph } from './components/file-type-glyph.tsx';
export type { FolderGlyphProps } from './components/folder-glyph.tsx';
export { FolderGlyph } from './components/folder-glyph.tsx';
export type { GlyphName, GlyphProps } from './components/glyph.tsx';
export { GLYPHS, Glyph } from './components/glyph.tsx';
export type { IconStrokeControlProps } from './components/icon-stroke-control.tsx';
export {
  clampIconStroke,
  ICON_STROKE_MAX,
  ICON_STROKE_MIN,
  IconStrokeControl,
} from './components/icon-stroke-control.tsx';
export * from './components/icons.tsx';
export type {
  ContextGaugeProps,
  ProgressBarProps,
  WorkingIndicatorProps,
} from './components/indicators.tsx';
export { ContextGauge, ProgressBar, WorkingIndicator } from './components/indicators.tsx';
export type {
  CollapsibleSearchProps,
  InputProps,
  SearchInputProps,
  TextAreaProps,
} from './components/input.tsx';
export { CollapsibleSearch, Input, SearchInput, TextArea } from './components/input.tsx';
export type { MarkdownProps } from './components/markdown.tsx';
export { Markdown, widenUrlTransform } from './components/markdown.tsx';
export type {
  MessageActionsProps,
  MessageFootnoteProps,
  ModelFootnoteProps,
  ResponseSpeedProps,
} from './components/message-actions.tsx';
export {
  MessageActions,
  MessageFootnote,
  ModelFootnote,
  ResponseSpeed,
} from './components/message-actions.tsx';
export type { BranchSwitcherProps, EditableMessageProps } from './components/message-edit.tsx';
export { BranchSwitcher, EditableMessage } from './components/message-edit.tsx';
export type { MessageRowProps, ThreadProps } from './components/message-row.tsx';
export { MessageRow, Thread } from './components/message-row.tsx';
export type { EffortOption, ModelOption, ModelPickerProps } from './components/model-picker.tsx';
export { ModelPicker } from './components/model-picker.tsx';
export * from './components/open-split-button.tsx';
export type { PlanetLoaderProps } from './components/planet-loader.tsx';
export { PlanetLoader } from './components/planet-loader.tsx';
export {
  ORBIT_PERIOD_MS,
  orbitLight,
  PLANET_HOME,
  paintPlanet,
  planetCellsFor,
  planetLattice,
  planetMarks,
  planetSpecFor,
} from './components/planet-model.ts';
export type { PopoverContentProps } from './components/popover.tsx';
export {
  Popover,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from './components/popover.tsx';
export type { PresentCardProps, PresentedItem, PresentKind } from './components/present-card.tsx';
export { baseName, kindLine, PresentCard } from './components/present-card.tsx';
export type {
  QuestionAnswer,
  QuestionCardProps,
  QuestionMode,
  QuestionOption,
} from './components/question-card.tsx';
export { QuestionCard } from './components/question-card.tsx';
export type { ScrollAreaProps } from './components/scroll-area.tsx';
export { ScrollArea } from './components/scroll-area.tsx';
export type { SelectItemProps, SelectTriggerProps } from './components/select.tsx';
export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './components/select.tsx';
export type { ShimmerTextProps, ThinkingBlockProps } from './components/shimmer.tsx';
export {
  isLongThought,
  LONG_THINKING_THRESHOLD,
  ShimmerText,
  ThinkingBlock,
  thinkingLabel,
} from './components/shimmer.tsx';
export type {
  SidebarFooterProps,
  SidebarProps,
  SidebarRowProps,
  SidebarSectionProps,
} from './components/sidebar.tsx';
export {
  Sidebar,
  SidebarFooter,
  SidebarRow,
  SidebarScroll,
  SidebarSection,
} from './components/sidebar.tsx';
export type { SliderProps } from './components/slider.tsx';
export { Slider } from './components/slider.tsx';
export type { SpinnerProps } from './components/spinner.tsx';
export { Spinner } from './components/spinner.tsx';
export type { SuggestionItem, SuggestionListProps } from './components/suggestion-list.tsx';
export { SuggestionList } from './components/suggestion-list.tsx';
export type { ToastProps, ToastTone } from './components/toast.tsx';
export { Toast, ToastAction, ToastProvider, ToastViewport } from './components/toast.tsx';
export type {
  FileExtIconProps,
  ToolIconKind,
  ToolIconProps,
} from './components/tool-icons.tsx';
export { FileExtIcon, fileExt, ToolIcon, toolIcon } from './components/tool-icons.tsx';
export type { TooltipProps } from './components/tooltip.tsx';
export { setTooltipPointerProbe, Tooltip, TooltipProvider } from './components/tooltip.tsx';
export type { MainSurfaceProps, TopBarProps } from './components/top-bar.tsx';
export { MainSurface, TopBar, TopBarTitle } from './components/top-bar.tsx';
export type {
  WebSearchResultData,
  WebSearchResultItemProps,
  WebSearchResultsProps,
} from './components/web-search.tsx';
export {
  OpenUrlProvider,
  SiteIconProvider,
  type UseSiteIcon,
  useOpenUrl,
  WebSearchResultItem,
  WebSearchResults,
} from './components/web-search.tsx';
export type { WorkingMarkProps } from './components/working-mark.tsx';
export { WorkingMark } from './components/working-mark.tsx';
export type { VariantProps, VariantSelection, VariantsConfig } from './define-variants.ts';
export { defineVariants } from './define-variants.ts';

/* Focus-ring modality — see focus-ring.ts for why `:focus-visible` alone was
   not enough, and base.css for the token it drives. */
export {
  FOCUS_RING_ATTR,
  installFocusRingTracking,
  isNavigationKey,
  nextFocusRingMode,
} from './focus-ring.ts';

/* Syntax highlighting for code fences — highlight.js with a fixed grammar set,
   emitting hljs-* classes that styles/syntax.css maps onto --pd-syntax-*. */
export type { Highlighted } from './highlight.ts';
export {
  escapeHtml,
  highlightCode,
  highlightLanguage,
  splitHighlightedLines,
} from './highlight.ts';
