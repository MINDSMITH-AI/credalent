export { Accordion, AccordionGroup } from './Accordion.tsx';
export { Avatar } from './Avatar.tsx';
export type { AvatarProps, AvatarSize } from './Avatar.tsx';
export type { AccordionProps } from './Accordion.tsx';
export { Button, buttonClassName } from './Button.tsx';
export type { ButtonProps, ButtonSize, ButtonVariant } from './Button.tsx';
export { Card, CardHead } from './Card.tsx';
export type { CardHeadProps, CardProps } from './Card.tsx';
export { Skeleton } from './Skeleton.tsx';
export type { SkeletonProps } from './Skeleton.tsx';
export { Checkbox } from './Checkbox.tsx';
export type { CheckboxProps } from './Checkbox.tsx';
export { ButtonRow } from './ButtonRow.tsx';
export type { ButtonSlots } from './ButtonRow.tsx';
export { Dialog, DialogClose, DialogFooter } from './Dialog.tsx';
export type { DialogProps } from './Dialog.tsx';
export { IconButton } from './IconButton.tsx';
export { IconChip } from './IconChip.tsx';
export type { IconChipProps } from './IconChip.tsx';
export type { IconButtonProps } from './IconButton.tsx';
export { Field, FieldError, Input, Label, Textarea } from './Field.tsx';
export { Select } from './Select.tsx';
export { FormFooter } from './FormFooter.tsx';
export type { FormFooterProps } from './FormFooter.tsx';
export type { FieldControlProps, FieldProps, InputProps, LabelProps, TextareaProps } from './Field.tsx';
export type { SelectProps } from './Select.tsx';
export { RepeatingGroup } from './RepeatingGroup.tsx';
export { RepeatingRows } from './RepeatingRows.tsx';
export { CardRadioGroup, IconRadioGroup, RadioGroup, SegmentedControl, TabRadioGroup } from './RadioGroup.tsx';
export type { ChoiceOption, RadioGroupProps } from './RadioGroup.tsx';
export { Toast, ToastProvider } from './Toast.tsx';
export type { ToastProps, ToastProviderProps } from './Toast.tsx';
export { Tooltip } from './Tooltip.tsx';
export {
  LineChart,
  PeriodBars,
  Waterfall,
  type LineChartProps,
  type Period,
  type PeriodBarsProps,
  type WaterfallProps,
} from './TrendCharts.tsx';
export type { TooltipProps } from './Tooltip.tsx';
export { Popover } from './Popover.tsx';
export type { PopoverProps } from './Popover.tsx';
export { Menu } from './Menu.tsx';
export type { MenuItem, MenuProps } from './Menu.tsx';

export { EvidenceHighlight } from './EvidenceHighlight.tsx';
export { SourceLine } from './EvidenceHighlight.tsx';
export type { Citation, EvidenceHighlightProps } from './EvidenceHighlight.tsx';
export { ProvenanceTag } from './ProvenanceTag.tsx';
export type { Provenance, ProvenanceTagProps } from './ProvenanceTag.tsx';
export { StrengthMeter } from './StrengthMeter.tsx';
export type { Strength, StrengthMeterProps } from './StrengthMeter.tsx';
export { Kpi, Stat } from './Kpi.tsx';
export type { KpiProps, StatProps } from './Kpi.tsx';
export { Hbar, Mix, Pipeline, ScoreKey, Vbar } from './Charts.tsx';
export type {
  HbarProps,
  HbarRow,
  MixProps,
  ScoreKeyProps,
  PipelineProps,
  PipelineStage,
  VbarBar,
  VbarProps,
} from './Charts.tsx';
export { NotAvailable, ValueBasis } from './ValueBasis.tsx';
export type { ValueBasisKind, ValueBasisProps } from './ValueBasis.tsx';

// AIV-P0-024: preview-confirm card and assistant drawer frame
export { AssistantDrawer } from './AssistantDrawer.tsx';
export type { AssistantDrawerProps } from './AssistantDrawer.tsx';
export { onePress } from './onePress.ts';
export { PreviewBanner, PreviewConfirmCard, SuccessBanner } from './PreviewConfirm.tsx';
export type { PreviewConfirmCardProps, PreviewConfirmProps, SuccessBannerProps } from './PreviewConfirm.tsx';

// AIV-P0-021: data table, filter tabs, status badges and bulk-action bar
export { BulkActionBar } from './BulkActionBar.tsx';
export type { BulkAction, BulkActionBarProps, BulkPreviewHandler } from './BulkActionBar.tsx';
export { Chip, ReviewBadge, StatusBadge } from './Chip.tsx';
export type {
  ChipProps,
  ChipTone,
  ReviewBadgeProps,
  ReviewStatus,
  StatusBadgeProps,
  StatusBadgeStatus,
} from './Chip.tsx';
export { DataTable } from './DataTable.tsx';
export type {
  DataTableColumn,
  DataTableProps,
  DataTableSelection,
  DataTableSort,
  DataTableStack,
  SortDirection,
} from './DataTable.tsx';
export { FilterTabs } from './FilterTabs.tsx';
export type { FilterTab, FilterTabsProps } from './FilterTabs.tsx';

// AIV-P0-023: score with uncertainty, competency row and need-versus-proven
export { CompetencyRow } from './CompetencyRow.tsx';
export type { CompetencyRowProps } from './CompetencyRow.tsx';
export { NeedLevelBar, NeedVsProvenBar, ScoreWithUncertainty } from './ScoreBar.tsx';
export { ClaimHatch } from './ClaimHatch.tsx';
export type { NeedLevelBarProps, NeedVsProvenBarProps, ScoreWithUncertaintyProps } from './ScoreBar.tsx';
export { Rank } from './Rank.tsx';
export type { RankProps } from './Rank.tsx';
export { Ring } from './Ring.tsx';
export type { RingProps } from './Ring.tsx';

// AIV-P3-003: the level a job needs, on the candidate site; AIV-P1-034: how many competencies meet the need ("4 of 6")
export { LevelMeter } from './LevelMeter.tsx';
export type { LevelMeterProps } from './LevelMeter.tsx';

// AIV-P0-016: the upload control of the Portal and CApply artboards
export { FilePicker } from './FilePicker.tsx';
export type { FilePickerProps, FolderFile } from './FilePicker.tsx';
// AIV-P1-101: its upload arrow, for "Import candidates" and the "Upload CVs" card too
export { UploadIcon } from './UploadIcon.tsx';
export { ArchiveIcon, ClockIcon, PeopleIcon } from './FlagIcons.tsx';
// AIV-P2-071: the Calibrate controls' icons
export {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CheckIcon,
  PencilIcon,
  SendIcon,
  SparkleIcon,
} from './ViewIcons.tsx';
export { CloseIcon } from './CloseIcon.tsx';

// AIV-P2-077: a workspace's logo tile and accent strip (ADR-016)
export { BellButton } from './BellButton.tsx';
export type { BellButtonProps } from './BellButton.tsx';
export { BrandScope, BrandStrip, BrandTile } from './BrandTile.tsx';
export type { BrandAccent } from './BrandTile.tsx';

// AIV-P1-360: the site header's navigation behind a labelled Menu on a phone, shared by the website and candidate site
export { NavMenu } from './NavMenu.tsx';
export type { NavMenuProps } from './NavMenu.tsx';

// AIV-P1-358: a header's actions behind "Actions" on a phone, one primary visible
export { ActionsMenu } from './ActionsMenu.tsx';
export type { ActionsMenuProps } from './ActionsMenu.tsx';

// AIV-P1-338: the one header every recruiter page starts with
export { PageHeader } from './PageHeader.tsx';
export type { PageHeaderProps } from './PageHeader.tsx';
// AIV-P1-334: the one logo, public header and public footer
export { Logo } from './Logo.tsx';
export type { LogoProps } from './Logo.tsx';
export { PublicHeader } from './PublicHeader.tsx';
export type { PublicHeaderProps } from './PublicHeader.tsx';
export { PublicFooter } from './PublicFooter.tsx';
export type { PublicFooterProps } from './PublicFooter.tsx';

// AIV-P1-504: Credalent Blue structure (tile, note, assistant strip, empty state, steps, chain, ink panel, link)
export { Tile } from './Tile.tsx';
export type { TileProps, TileTone } from './Tile.tsx';
export { MessageBubble } from './MessageBubble.tsx';
export type { MessageBubbleProps } from './MessageBubble.tsx';
export { Note } from './Note.tsx';
export type { NoteProps, NoteTone } from './Note.tsx';
export { Agent, AgentPreferenceProvider } from './Agent.tsx';
export { PageContainer } from './PageContainer.tsx';
export type { PageContainerProps } from './PageContainer.tsx';
export { RowActions } from './RowActions.tsx';
export type { RowAction } from './RowActions.tsx';
export { PageLayout } from './PageLayout.tsx';
export type { PageLayoutProps } from './PageLayout.tsx';
export { Toolbar, ToolbarSearch } from './Toolbar.tsx';
export { ToolbarSelect } from './ToolbarSelect.tsx';
export type { ToolbarProps } from './Toolbar.tsx';
export type { ToolbarSelectProps } from './ToolbarSelect.tsx';
export { TaskList, TaskRow } from './TaskRow.tsx';
export type { Task, TaskListProps, TaskRowProps } from './TaskRow.tsx';
export type { AgentPreference, AgentProps, AgentSuggestion } from './Agent.tsx';
export { Empty } from './Empty.tsx';
export type { EmptyProps } from './Empty.tsx';
export { Stepper } from './Stepper.tsx';
export type { StepperProps } from './Stepper.tsx';
export { Steps } from './Steps.tsx';
export type { StepsProps } from './Steps.tsx';
export { Chain } from './Chain.tsx';
export type { ChainNode, ChainProps } from './Chain.tsx';
export { PageTabs } from './PageTabs.tsx';
export type { PageTabsProps } from './PageTabs.tsx';
export { Pager } from './Pager.tsx';
export type { PagerProps } from './Pager.tsx';
export { Panel } from './Panel.tsx';
export type { PanelProps } from './Panel.tsx';
export { Link } from './Link.tsx';

// AIV-P1-694: the trail above a page title
export { Breadcrumb } from './Breadcrumb.tsx';
export type { BreadcrumbProps } from './Breadcrumb.tsx';

// AIV-P5-043: a page and an action the workspace's plan does not include
export { LockedButton, LockedMore, LockedMoreProvider, LockedState } from './Locked.tsx';
