import { widgetCountsByTask, syncTableWidgetTitles } from '../db/widgets'
import { setSiteNotifications, siteNotificationsAllowed } from '../webNotifications'
import {
  listContacts,
  listContactsForNode,
  createContact,
  updateContact,
  deleteContact,
  linkContact,
  unlinkContact,
  listNodesForContact
} from '../db/contacts'
import {
  listMailTags,
  createMailTag,
  updateMailTag,
  deleteMailTag,
  pinToTag,
  excludeFromTag,
  reorderMailTags
} from '../db/mailTags'
import { resolveWidgetInputs, widgetActionScope } from '../db/widgetInputs'
import type { ContactDraft, ContactPatch, MailTagDraft, MailTagPatch } from '@shared/types'
import { buildMetricBinding, planFindingsDelivery, refineDashboardPlan } from '../ai/anthropic'
import { normalizeFindings } from '@shared/browseFindings'
import {
  listCalendars as listExternalCalendars,
  getCalendar as getExternalCalendar,
  createCalendar as createExternalCalendar,
  ensureDefaultInternalCalendar,
  setDefaultInternalCalendar,
  updateCalendar as updateExternalCalendar,
  deleteCalendar as deleteExternalCalendar,
  listEvents as listExternalEvents
} from '../db/externalCalendars'
import { syncCalendar, feedUrlProblem } from '../calendar/sync'
import { pushInternalCalendar } from '../calendar/push'
import {
  connect as connectOAuth,
  listAccounts as listOAuthAccounts,
  getProviderConfig,
  setProviderConfig,
  listRemoteCalendars
} from '../calendar/oauth'
import type { ExternalCalendarDraft } from '@shared/types'
import {
  createLiveDesk,
  publishProjection,
  publishLiveBundle,
  uploadLiveAsset,
  setLivePaused,
  stopLiveDesk,
  noteCheck,
  liveDeskFor,
  allLiveDesks
} from '../livePublisher'
import { app, ipcMain, BrowserWindow, dialog, systemPreferences, webContents as allWebContents, type WebContents } from 'electron'
import {
  addExtension,
  listExtensions,
  removeExtension,
  setExtensionEnabled
} from '../browserExtensions'
import { openExternalSafe } from '../safeOpenExternal'
import {
  closeDeskPopup,
  focusDeskPopup,
  getDeskPopupMode,
  listDeskPopups,
  openDeskPopupExternally,
  setDeskPopupBounds,
  setDeskPopupNativeMode
} from '../deskPopups'
import { coverMacFolders, hideMacFolders, macFoldersStatus, restartMacFolders, showMacFolders } from '../macFolders'
import type { MacFoldersRect } from '@shared/macFolders'
import type { PopupRect } from '@shared/deskPopup'
import { getKeepSignedInState, logConnectedAppSignedOut, setKeepSignedIn } from '../sessionPersistence'
import { detectPreviewBuild } from '../appMode'
import { writeFile, readFile } from 'node:fs/promises'
import {
  createWidgetFile,
  exportWidgetFile,
  getWidgetFile,
  importPlexiiFileText,
  exportPlexiiFileText,
  listWidgetFileInstances,
  listWidgetFilePlacements,
  listWidgetFiles,
  placeWidgetFile,
  createAndPlaceWidgetFile,
  promoteWidgetToFile,
  trashWidgetFile,
  updateWidgetFile,
  onTableChanged,
  type PlacementDraft
} from '../db/widgetFiles'
import type { WidgetFileDraft, WidgetFilePatch, AiResearchOpts } from '@shared/types'
import { proposeContext } from '../ai/aiContext'
import { clearQueryVectorCache } from '../ai/embeddings'
import {
  parseWidgetFileBody,
  widgetFileExportName,
  WIDGET_FILE_TYPES,
  DOCUMENT_FILE_TYPES
} from '@shared/widgetFiles'
import { join as pathJoin } from 'node:path'
import { buildMeetingIcs } from '@shared/ics'
import { consumePendingAuthHandoff, consumePendingShareToken, consumePendingMeetRoom, consumePendingMdEditPath, takeAuthNotices } from '../authProtocol'
import { createSignIn } from '../signInNonce'
import { clearDeskHandoff, importDeskHandoff, pendingDeskHandoff } from '../deskHandoffReceiver'
import { askWithDialog, beginLiteRoom, clearLiteRoom, pendingLiteRoom } from '../liteRoomReceiver'
import { takeOpenedPlexiiFiles } from '../plexiiFileOpen'
import { offlineSignInEmail, rememberOfflineSignIn, verifyOfflineSignIn } from '../db/offlineSignIn'
import {
  checkForUpdates,
  getCurrentUpdateState,
  installUpdateAndRestart,
  openDownloadPage,
  downloadAndInstallMacUpdate
} from '../autoUpdate'
import {
  clearSecret,
  encryptionAvailable,
  hint,
  resolveAnthropicKey,
  resolveOpenAIKey,
  setSecret,
  setAiMode,
  type AiMode
} from '../settingsStore'
import { searchGifs } from '../gifSearch'
import { withWebSearchOptIn } from '../webSearchOptIn'
import { getPrivacyPrefs, setPrivacyPrefs, type PrivacyPrefs } from '../privacyPrefs'
import { getSiteIcon } from '../siteIcons'
import {
  collectPending,
  collectPendingOrg,
  collectPendingShared,
  markPushed,
  advanceBaseRev,
  applyRemote,
  applyRemoteOrg,
  applyRemoteShared,
  stampSharedDesk,
  adoptSharedDesk,
  pruneSharedDesk,
  getSyncCursor,
  setSyncCursor,
  getSyncCursorOrg,
  setSyncCursorOrg,
  getSyncCursorShared,
  setSyncCursorShared,
  listLocalSharedRoots,
  byOrigin,
  asSyncApply,
  type RemoteItem
} from '../db/workspaceSync'
import { invalidateAnthropicClient } from '../ai/anthropic'
import {
  getAiStatus,
  refreshCredits,
  startTopUp,
  onCreditEvent,
  markEmailVerified,
  resetCreditCache,
  invalidateCreditClient
} from '../ai/creditMode'
import * as mailAccount from '../mail/mailAccount'
import type { MailAccountConfig } from '../mail/mailAccount'
import {
  testConnection as testMailConnection,
  listInbox,
  getMessage,
  markSeen,
  resetConnection as resetMailConnection, archiveMessage,
  listMailboxes, createMailbox, moveMessage, trashMessage, junkMessage } from '../mail/imap'
import { triageInbox, liveTriageDeps, TRIAGE_BATCH } from '../ai/mailTriage'
import { contextWindowError } from '../ai/promptFit'
import { isUsableCategoryName } from '@shared/mailTriage'
// NOTE: mail-OAuth wiring temporarily reverted for the 4.1.1 release. The
// ../mail/oauth and ../mail/oauthProviders modules, explainImapError, and the
// mailAccount OAuth methods were referenced here but never committed, which broke
// the build on a clean checkout. Re-add these imports + the two handlers below
// (mail:oauthProviders / mail:oauthConnect) once those modules land.
import {
  listDocuments,
  listTrashedDocuments,
  getDocument,
  createDocument,
  updateDocument,
  updateDocumentBody,
  upsertDocument,
  trashDocument,
  restoreDocument,
  deleteDocument
} from '../db/documents'
import { captureDocSnapshot, listDocSnapshots, restoreDocSnapshot } from '../db/docSnapshots'
import { listDocComments, addDocComment, resolveDocComment, setDocCommentAnchor } from '../db/docComments'
import { searchAll, setMailSearchCache } from '../db/search'
import { ingestHeaderPage, backfillBodies } from '../mail/mailIngest'
import { searchStoredMail, storedThread, getStoredAttachments } from '../db/mailStore'
import type { MailSearchFilter } from '@shared/types'
import { mailSyncProgress } from '../mail/mailSync'
import { getAccountKey as getMailAccountKey } from '../mail/mailAccount'

// Unseen mail uids already announced with a desktop notification, so a banner
// fires once per message per app run (the renderer polls mail:list).
const announcedMailUids = new Set<number>()
import { getActiveOrgId, setActiveOrgId } from '../db/activeOrg'
import { getDb } from '../db/database'
import {
  applyRemoteWorkItemSnapshot,
  applyRemoteWorkItemAttr,
  applyRemoteWorkItemTrash,
  createWorkItem,
  listWorkItems,
  getWorkItem,
  updateWorkItemFields,
  setWorkItemState,
  reclassifyWorkItem,
  snoozeWorkItem,
  markWorkItemRead,
  clearWorkItemDetached,
  attentionBadgeCounts,
  type WorkItemDraft,
  type WorkItemState,
  type WorkItemActor
} from '../db/workItems'
import { postNotification, type PostInput } from '../notifications/substrate'
import { classifyCapture } from '../ai/intentClassify'
import { saveTranscriptSegments, listTranscriptSegments } from '../db/transcripts'
import { enhanceRecord, type EnhanceInput } from '../ai/enhanceRecord'
import { extractCommitments, type ExtractInput } from '../ai/extractCommitments'
import {
  saveAudioTakes,
  audioInfo,
  setKeepAudio,
  revealAudio,
  getAudioRetention,
  setAudioRetention,
  sweepMeetingAudio,
  type AudioTakeIn,
  type RetentionMode, loadAudioTakes } from '../meetingAudio'
import { ensureSegmentRecall, searchMeetingSegments } from '../segmentRecall'
import { buildMeetingPrep, getSeriesPrefs, setSeriesPrefs } from '../meetingPrep'
import { exportMeeting } from '../meetingExport'
import type { TranscriptSegmentDraft } from '@shared/meetings'
import { extractPeople } from '../ai/peopleExtract'
import { listPeopleDirectory } from '../peopleDirectory'
import { selectItemsForPlan } from '../ai/planSelect'
import {
  ensureSignalSchema,
  recordSignal,
  listSignals,
  matchState,
  markPrompted,
  recordOutcome as recordSignalOutcome
} from '../db/signals'
import { proposeCleanup } from '../ai/cleanupRewrite'
import { staleDesks } from '../db/nodeActivity'
import { createDeskLayoutStore } from '../db/deskLayoutStore'
import type { DeskLayout, DeviceClass, WorkcentreLayout } from '@shared/deskLayout'
import { generateDocument, processMeetingEnd, generateDesignContent, generateDesignVariations, planDesignLayout, setConversationSnapshot } from '../ai/anthropic'
import { generateImage, generateImageToFile } from '../imageGen'
import { generateCustomWidget, nameCustomWidget } from '../ai/customWidget'
import {
  listCustomWidgets,
  getCustomWidget,
  saveCustomWidget,
  deleteCustomWidget,
  markCustomWidgetUsed
} from '../db/customWidgets'
import { exportDesign } from '../designExport'
import { exportDraw } from '../drawExport'
import { pickDrawImportFiles, renderDrawPdfPage } from '../drawImport'
import { readDrawClipboard, writeDrawClipboard } from '../drawClipboard'
import { readAppClipboard } from '../appClipboard'
import { exportMap } from '../mapExport'
import { importVsdx } from '../mapImport'
import { searchStockPhotos, fetchImageDataUrl, removeBackground } from '../stockMedia'
import { setPeopleDirectory, type DirectoryPerson } from '../peopleDirectory'
import { setSelfAccountId } from '../selfAccount'
import type { DesignBody } from '@shared/design'
import type { DrawBody } from '@shared/draw'
import { getBrandKit, saveBrandKit, hasBrandKit } from '../db/brandKit'
import type { OrgBrandKit } from '@shared/brandKit'
import type { DocType, DocumentDraft, DocumentPatch, FbDocument, MailSendInput } from '@shared/types'
import { sendMail } from '../mail/smtp'
import { suggestReply, resetToneCache } from '../mail/aiReply'
import { getModelClient } from '../ai/modelClient'
import { clientForKey, withCloudGrant } from '../ai/local/providerRouter'
import {
  createNode,
  deleteNode,
  deleteNodePermanent,
  moveNodeToOrg,
  restoreNodes,
  getNode,
  listNodes,
  listTrash,
  restoreTree,
  moveNode,
  updateNode,
  ensureSharedContainer
} from '../db/nodes'
import {
  listDeletedElsewhere,
  restoreDeletedElsewhere,
  deleteForeverDeletedElsewhere,
  type DeletedElsewhereKind
} from '../db/syncTrash'
import { relateNodes, unrelateNodes, listRelatedNodeIds } from '../db/nodeRelations'
import {
  emitObjectEvent,
  mirrorUserRelation,
  unmirrorUserRelation,
  relatedObjectIds as ceRelatedObjectIds,
  healthFor as ceHealthFor,
  markReviewed as ceMarkReviewed,
  decisionImpactForObject as ceDecisionImpactForObject,
  createDecision as ceCreateDecision,
  cancelDecision as ceCancelDecision,
  listDecisions as ceListDecisions,
  decisionsForObject as ceDecisionsForObject,
  backfillWidgetLinkRelations as ceBackfillWidgetLinkRelations,
  liveResumeForDesk as ceLiveResumeForDesk
} from '../context/engine'
import { plexiId } from '@shared/plexiId'
import type { MaterialityInput } from '../context/materiality'
import { isRealCreate, isRealDelete, stateChanged } from '../context/objectEventGuards'
import type { WriteOrigin } from '../../shared/writeOrigin'
import {
  bringToFront,
  createWidget,
  deleteWidget,
  restoreWidget,
  getWidget,
  listWidgetsByTask,
  listWidgetsByKind,
  updateWidget, createWidgetIfTaskExists } from '../db/widgets'
import { collectTelemetry, recordAiCall, setOnboardingSummary } from '../db/telemetry'
import { recordCrash, listCrashes, listUnforwarded, markForwarded } from '../db/crashLog'
import {
  recordEvent as recordChangeEvent,
  unsyncedEvents as unsyncedChangeEvents,
  markSynced as markChangeSynced,
  type RecordInput as ChangeRecordInput
} from '../db/changeLog'
import { getLaunchInfo } from '../launchVersion'
import {
  createLink,
  deleteLink,
  getLink,
  listLinksByTask,
  updateLink,
  type WireUpdate
} from '../db/widgetLinks'
import {
  recordWireRun,
  listWireRunsByWire,
  type WireRunInput
} from '../db/wireRuns'
import {
  branchSnapshot,
  createSnapshot,
  getSnapshot,
  listSnapshots,
  restoreSnapshot
} from '../db/canvasSnapshots'
import {
  accountEmail,
  clearSession,
  loadAccountState,
  anonymousLaunchAllowed,
  saveSession,
  setSkipped
} from '../db/account'
import {
  executeAction,
  openSettingsAppPlain,
  revealAppBundleInFinder,
  type ExecuteResult
} from '../streamdeckActions'
import { loadUniversalDeck, saveUniversalDeck } from '../db/speeddeck'
import type { StreamDeckAction } from '@shared/streamdeck'
import {
  acceptShare,
  createShareLink,
  deleteShareLink,
  listAllShareLinks,
  listSharedWithMe,
  removeSharedItem,
  revokeShareLink,
  setShareLinkScope
} from '../db/shares'
import {
  createTemplateFromTask,
  deleteTemplate,
  listTemplates
} from '../db/templates'
import {
  createSnippet,
  deleteSnippet,
  forkSnippet,
  getSnippet,
  listSnippets,
  recordSnippetUse,
  updateSnippet
} from '../db/snippets'
import { notifySnippetChanged } from '../snippetEvents'
import type { SnippetDraft, SnippetPatch, SnippetQuery } from '@shared/snippets'
import { getRecentHistory, recordVisit } from '../db/browsing'
import {
  createConnectedApp,
  deleteConnectedApp,
  findConnectedAppByHostname,
  listConnectedApps,
  reorderConnectedApps,
  touchConnectedApp,
  updateConnectedApp
} from '../db/connectedApps'
import {
  describeLocalApp,
  isLocalAppRunning,
  launchLocalApp,
  pickLocalApp
} from '../localApps'
import {
  deleteFile,
  getFile,
  ingestFromBuffer,
  readFileBytes,
  listEntries as listFileEntries,
  getEntry as getFileEntry,
  folderPath as fileFolderPath,
  createFolder as createFileFolder,
  renameEntry as renameFileEntry,
  moveEntry as moveFileEntry,
  deleteEntry as deleteFileEntry,
  restoreEntries as restoreFileEntries,
  listTrashedEntries as listTrashedFileEntries,
  restoreEntryDeep as restoreFileEntryDeep,
  purgeEntry as purgeFileEntry,
  searchEntries as searchFileEntries,
  addTags as addFileTags,
  removeTag as removeFileTag,
  allTags as allFileTags,
  entriesByTag as fileEntriesByTag,
  untaggedEntries as untaggedFileEntries,
  listSmartFolders as listFileSmartFolders,
  createSmartFolder as createFileSmartFolder,
  deleteSmartFolder as deleteFileSmartFolder,
  smartFolderEntries as fileSmartFolderEntries,
  fileDocument,
  unfiledDocuments,
  locateDocument,
  hasFileBytes,
  filesMissingBytes,
  readFileBytesForSync,
  writeSyncedFileBytes,
  moveFileToOrg,
} from '../db/files'
import { ingestFromPath, importFolderTree } from '../db/filesFromDisk'
import { ingestImageFromUrl } from '../db/filesFromUrl'
import { extractFileText } from '../fileText'
import { ingestWorkspaceIntoBrain } from '../brainIngest'
import { extractDocText, retrieveSources, relatedDocuments } from '../workspaceSearch'
import {
  openExternalUrl,
  openLocalFile,
  pickAndIngestFile,
  pickFilesIntoFolder,
  revealFile,
  thumbnailForFile
} from '../filePreviews'
import {
  extractActionsFromTranscript,
  processTranscript,
  transcribeAudio,
  type ProcessMode,
  type TranscriptionProvider
} from '../ai/voiceNote'
import { preloadLocalWhisper } from '../ai/localWhisper'
import { enqueueLiveChunk } from '../ai/liveDecode'
import { getVoiceCommandPrefs, setVoiceCommandPrefs } from '../voiceCommandPref'
import {
  stopAgentRun
} from '../ai/browserActions'
import { runBrowserAgent, stopBrowserAgent, resolveBrowserConsent } from '../ai/browserAgent'
import { steerAgentRun } from '../ai/browserActions'
import { listConsent, revokeConsent } from '../browserConsent'
import {
  importFile,
  pickFileForImport,
  pickGridFileForImport,
  type ImportTargetKind
} from '../fileImport'
import {
  expandMindMapNode,
  listAvailableAgents,
  suggestAgentsForNode,
  type MindMapNodeKind,
  type LocalAgent
} from '../ai/mindMap'
import { generateDrawScene, type DrawGenerateInput } from '../ai/drawGenerate'
import {
  createAgent,
  type AgentModelTier,
  type AgentTool
} from '../ai/agentBuilder'
import { shell as electronShell } from 'electron'
import { invokeAgent } from '../ai/agentDispatcher'
import {
  recordOutcome,
  statsForSlug,
  undoLastApply
} from '../ai/agentHistory'
import {
  getTranscriptionProvider,
  setTranscriptionProvider,
  transcriptionProviderState
} from '../voiceProviderPref'
import {
  createRow,
  createTable,
  deleteRow,
  deleteTable,
  getTable,
  listRows,
  listTables,
  reorderRows,
  restoreRow,
  updateRow,
  updateTable
} from '../db/tables'
import {
  listKnowledge,
  getKnowledge,
  createKnowledge,
  updateKnowledge,
  deleteKnowledge
} from '../db/knowledge'
import type { KnowledgeDraft, KnowledgePatch } from '@shared/knowledge'
import {
  semanticSearchKnowledge,
  embedKnowledgeEntry,
  reindexKnowledge,
  knowledgeSemanticActive
} from '../semanticRetrieval'
import {
  embedDocument,
  reindexDocuments,
  documentSemanticActive
} from '../documentRetrieval'
import { reindexDocumentChunks } from '../chunkIndex'
import { enrichDocument, enrichAllDocuments } from '../ai/enrichDocuments'
import { brainCoverage } from '../brainCoverage'
import { documentScopeText } from '../passageRetrieval'
import { kickEmbeddingSweep } from '../ai/localAiSweeps'
import {
  exportWorkspaceJson,
  importWorkspaceJson,
  defaultWorkspaceExportName
} from '../db/workspaceExport'
import { buildDeskBundle, importDeskBundle, PICTURE_OMITTED_FOR_SIZE, type PrivateWidgetKept } from '../db/deskBundle'
import { listDeskSites, prepareSitePreview, resolvePresentation } from '../sitePreview'
import type { SharePresentationRequest } from '@shared/sitePresentation'
import { recordInvocation } from '../ai/agentHistory'
import { localModelStatus } from '../ai/localModel'
import { getDocMetadata } from '../db/docMetadata'
import { listMemories, addMemory, forgetMemory } from '../db/memory'
import { extractMemoryFromDocuments } from '../ai/extractMemory'
// The question is embedded under the Background AI tasks gate: a cloud embedder
// only while the person allows it, otherwise a local model or nothing.
import { gatedEmbedQueryTagged } from '../backgroundAiGate'
import { proactiveWelcome } from '../deskWelcomeGate'
import type { ProactiveWelcomeOpts } from '@shared/types'
import { lookupAnswer, storeAnswer, bumpAnswerCacheVersion } from '../ai/answerCache'
import type { MemoryKind } from '@shared/types'
import {
  getProjectPlan,
  setTaskPlan,
  addDependency,
  setDependency,
  removeDependency,
  captureBaseline,
  loadProjectCalendar,
  saveProjectCalendar,
  levelResources,
  rescheduleProject,
  listProjectSummaries
} from '../db/projectPlan'
import type { PlanTaskPatch, DepType } from '@shared/projects'
import type { WorkingCalendar } from '@shared/workingCalendar'
import { toProjectXml } from '@shared/projectXml'
import {
  listReports,
  getReport,
  createReport,
  updateReport,
  deleteReport,
  generateReport,
  runDueReports
} from '../db/reports'
import type { ReportDraft, ReportPatch } from '@shared/reports'
import {
  listFlows,
  getFlow,
  createFlow,
  updateFlow,
  deleteFlow,
  runFlow,
  runDueFlows
} from '../db/flows'
import type { FlowDraft, FlowPatch } from '@shared/flows'
import { listTokens, createToken, revokeToken, getApiConfig, setApiConfig, isValidApiPort } from '../db/apiTokens'
import { startApiServer, stopApiServer, isApiServerRunning, initApiServer } from '../apiServer'
import type { ApiScope } from '@shared/apiAccess'
import { applyTemplate } from '../templates'
import { deleteEmbedding } from '../db/embeddings'
import {
  listMeetings,
  getMeeting,
  createMeeting,
  updateMeeting,
  deleteMeeting
} from '../db/meetings'
import type { MeetingDraft, MeetingPatch } from '@shared/meetings'
import { listApps, getApp, createApp, updateApp, deleteApp } from '../db/apps'
import type { PlexiAppDraft, PlexiAppPatch } from '@shared/apps'
import { listForms, getForm, createForm, updateForm, deleteForm } from '../db/forms'
import type { PlexiFormDraft, PlexiFormPatch } from '@shared/forms'
import {
  listSignRequests,
  getSignRequest,
  createSignRequest,
  updateSignRequest,
  deleteSignRequest,
  sendSignRequest,
  signSignRequest,
  declineSignRequest,
  voidSignRequest
} from '../db/sign'
import type { PlexiSignDraft, PlexiSignPatch, SignAction } from '@shared/sign'
import type {
  FbRowDraft,
  FbRowPatch,
  FbTableDraft,
  FbTablePatch
} from '@shared/fields'
import { currentEnergy, logEnergy, recentEnergy } from '../db/energy'
import {
  createTimeBlock,
  deleteTimeBlock,
  listBlocksInRange,
  updateTimeBlock, materializeRecurringBlocks } from '../db/timeBlocks'
import { fireHaptic, isHapticsAvailable, type HapticFeel } from '../haptics'
import {
  backupInfo,
  snapshotBeforeSyncResume,
  createBackup,
  defaultExportName,
  restoreFromFile,
  validateBackupFile
} from '../db/backup'
import {
  changeMasterPassword,
  createEntry,
  createVault,
  decryptWithMaster,
  deleteEntry,
  encryptWithMaster,
  getUnlockedKeyCopy,
  getVaultMeta,
  isUnlocked,
  listEntries,
  lockVault,
  onVaultRekeyed,
  unlockVault,
  unlockWithKey,
  updateEntry
} from '../db/vault'
import {
  enrollUnlockMethod,
  forgetAllUnlockMethods,
  forgetUnlockMethod,
  listUnlockMethods,
  unlockWithMethod,
  type VaultUnlockMethodId
} from '../vaultUnlock'
import {
  completeFocusSession,
  listRecentSessions,
  startFocusSession
} from '../db/focusSessions'
import { deleteCluster, listClustersForTask, saveCluster } from '../db/focusClusters'
import {
  listConversations as listAiChatConversations,
  getConversation as getAiChatConversation,
  createConversation as createAiChatConversation,
  appendMessage as appendAiChatMessage,
  setMessageApplied as setAiChatMessageApplied,
  deleteConversation as deleteAiChatConversation,
  linkDesk as linkAiChatDesk,
  setConversationMode as setAiChatConversationMode,
  setConversationWebSearch as setAiChatConversationWebSearch
} from '../db/aiChat'
import { getRecentActivity, recordActivity } from '../db/activity'
import {
  generatePresenceNarration,
  buildFromPrompt,
  generateResume,
  proposeSmartStacks,
  designAgentProfile,
  regenerateLivingPage,
  runDeskAgent,
  runTransformWire,
  sendChat,
  sendChatStream,
  transformText,
  suggestWidgetSetup,
  suggestPageContent,
  suggestSetupWidgets,
  suggestFileTags,
  groupWidgetsByTopic,
  askWorkspace,
  askWorkspaceStream,
  suggestWorkspaceActions,
  suggestTableRows,
  summarizeRecentTrail,
  suggestDocContent,
  rewriteSelection,
  designAdvice,
  suggestSheetColumns,
  suggestFormula,
  fillSheetRange,
  generateSlideElements,
  runAgentStep,
  verifyAgentGoal
} from '../ai/anthropic'
import type { DesignBrief } from '@shared/designAdvicePrompt'
import { importDocx, exportDocx, exportPdf, pickImage, type PageSetupInput } from '../officeDocx'
import { printDocument, exportSheetPdf } from '../printDocument'
import type { PrintRequest, SheetPdfRequest } from '@shared/printJob'
import { importSheet, exportSheet } from '../sheetIo'
import { readXlsxSheetForDrop } from '../sheetXlsxRead'
import { runSheetMacro } from '../sheetMacro'
import { exportSlides, importPptx } from '../slidesIo'
import {getModelMode, setModelMode, MODEL_HAIKU} from '../ai/modelRouting'
import { describeWidgetForAgent } from '../ai/agentInputs'
// Static import (not a lazy require): electron-vite only bundles the static import
// graph, so a runtime require('../assistant/standupRun') throws MODULE_NOT_FOUND in
// the built app.
import { runStandup } from '../assistant/standupRun'
import type {
  ActivityRecordDraft,
  ChatRequest,
  ConnectedAppDraft,
  ConnectedAppPatch,
  EnergyLevel,
  TimeBlockDraft,
  TimeBlockPatch,
  FocusSessionCompletePatch,
  FocusSessionStartDraft,
  ModelMode,
  NodeDraft,
  NodePatch,
  VaultEntryDraft,
  VaultEntryPatch,
  Widget,
  WidgetDraft,
  WidgetPatch,
  WireType,
  ActionProposal,
  AppliedProposal,
  AiChatConversationContext,
  ChatMentionRef,
  ChatQuestion,
  ChatSource,
  ChatUiBlock,
  AnswerGrounding,
  StoredTrace,
  FocusClusterDraft
} from '@shared/types'

// A plain-language description of the content format a wired output widget
// expects, so a desk agent can produce the right shape for each one.
function outputFormatHint(w: { kind: string; content: string | null }): string {
  switch (w.kind) {
    case 'markdown':
      return 'Markdown'
    case 'page':
      return 'a document written in Markdown (headings, bullet lists, paragraphs)'
    case 'sticky':
    case 'note':
      return 'plain text'
    case 'card':
      return 'a short title on the first line, then the body'
    case 'table':
      return 'a list of items, one per line (the app turns them into typed table rows)'
    case 'mindmap':
      return 'an outline: the first line is the root, then one item per line'
    case 'field': {
      try {
        const t = (JSON.parse(w.content || '{}') as { def?: { type?: string } }).def?.type
        if (t === 'number') return 'a single number'
        if (t === 'date') return 'a date'
        if (t === 'checkbox') return 'yes or no'
        if (t === 'single-select' || t === 'multi-select') return 'one of the field’s options'
      } catch {
        /* fall through */
      }
      return 'a short single value'
    }
    default:
      return 'plain text'
  }
}

// Derive a deterministic materiality input from a node's real fields (PLX-CTX-011:
// no model call). Higher importance, org reach and confirmed relations raise the
// score; a completed desk scores as final-stage work.
function materialityForNode(node: {
  id: string
  importance: number
  status: string
  parentId: string | null
  sharedFromHandle: string | null
}): MaterialityInput {
  const related = ceRelatedObjectIds(node.id).length
  const stage: MaterialityInput['workflowStage'] =
    node.status === 'done' ? 'final' : node.status === 'open' ? 'active' : 'review'
  return {
    affectedObjectCount: related,
    decisionImpact: node.importance >= 4 ? 'high' : node.importance >= 3 ? 'low' : 'none',
    relationshipDepth: related > 0 ? 1 : 0,
    organisationalReach: node.sharedFromHandle ? 'team' : node.parentId ? 'desk' : 'self',
    userRole: 'owner',
    workflowStage: stage,
    historicalSignificance: Math.min(1, node.importance / 5)
  }
}

// Materiality inputs for a Widget (Object). A change scores as material when the
// widget is referenced by a live Decision or has confirmed relations, so a
// content change to a decision-linked or well-connected widget can escalate its
// Context Health, while an isolated note stays a quiet "changed".
function materialityForWidget(widget: {
  id: string
  kind: string
  parentSectionId: string | null
}): MaterialityInput {
  const related = ceRelatedObjectIds(widget.id).length
  const decisionImpact = ceDecisionImpactForObject(widget.id)
  return {
    affectedObjectCount: related,
    decisionImpact,
    relationshipDepth: related > 0 ? 1 : 0,
    organisationalReach: 'desk',
    userRole: 'owner',
    workflowStage: 'active',
    historicalSignificance: decisionImpact === 'high' ? 0.6 : 0.2
  }
}

// Context Health for any object id, resolving whether it is a node (Desk/Room) or
// a widget and applying the matching materiality. Shared by context:health and the
// decisions risk report.
function objectHealth(id: string): ReturnType<typeof ceHealthFor> {
  const node = getNode(id)
  if (node) return ceHealthFor(id, materialityForNode(node))
  const widget = getWidget(id)
  if (widget) return ceHealthFor(id, materialityForWidget(widget))
  return { objectId: id, state: 'current', materiality: null, changedEventCount: 0, decisionsAtRisk: [] }
}

// Lazily-constructed desk-layout overlay store, bound to the app DB on first use
// (getDb() is ready by the time any IPC handler fires). Its constructor creates
// the desk_layouts table if absent.
let _deskLayoutStore: ReturnType<typeof createDeskLayoutStore> | null = null
function deskLayoutStore(): ReturnType<typeof createDeskLayoutStore> {
  if (!_deskLayoutStore) _deskLayoutStore = createDeskLayoutStore(getDb())
  return _deskLayoutStore
}

export function registerIpcHandlers(): void {
  // ── Body-double cross-window relay ──────────────────────────────────────
  // BroadcastChannel is per-renderer-process — fine for two browser tabs,
  // useless for two Electron windows. The bridge below lets the local-mock
  // matcher work across multiple PlexiDesk windows on the same machine:
  // when one renderer sends a `fb:body-double-bus` message, main forwards
  // it to every OTHER renderer. The wire format is whatever the matcher
  // wants — main treats payloads as opaque blobs.
  ipcMain.on('fb:body-double-bus', (event, payload: unknown) => {
    for (const win of BrowserWindow.getAllWindows()) {
      const wc: WebContents = win.webContents
      if (wc.id === event.sender.id) continue
      try {
        wc.send('fb:body-double-bus', payload)
      } catch {
        // window may have closed mid-broadcast — ignore
      }
    }
  })

  // The workItems:* namespace (Attention S3, §4) — every verb wraps the S2
  // db-module functions (F008 one code path); create carries the typed
  // refusal codes (flag OFF / un-migrated / non-personal scope) to the caller.
  ipcMain.handle('workItems:list', () => listWorkItems())
  ipcMain.handle('workItems:get', (_e, id: string) => getWorkItem(id))
  ipcMain.handle('workItems:create', (_e, draft: WorkItemDraft, actor?: WorkItemActor) =>
    createWorkItem(draft, actor)
  )
  ipcMain.handle(
    'workItems:updateFields',
    (_e, id: string, patch: Record<string, unknown>, actor?: WorkItemActor) =>
      updateWorkItemFields(id, patch, actor)
  )
  ipcMain.handle('workItems:setState', (_e, id: string, state: WorkItemState, actor?: WorkItemActor) =>
    setWorkItemState(id, state, actor)
  )
  ipcMain.handle('workItems:reclassify', (_e, id: string, intentClass: string) =>
    reclassifyWorkItem(id, intentClass)
  )
  ipcMain.handle('workItems:snooze', (_e, id: string, until: number | null) =>
    snoozeWorkItem(id, until)
  )
  ipcMain.handle('workItems:markRead', (_e, id: string) => markWorkItemRead(id))
  ipcMain.handle('workItems:clearDetached', (_e, id: string) => clearWorkItemDetached(id))
  ipcMain.handle('workItems:badgeCounts', () => attentionBadgeCounts())
  // S5: the capture classifier (hard rules first — zero model latency on the
  // common cases; Haiku fallback; loose_thought floor) and the capability
  // probe surfaces can gate on.
  // M2c (CR-13) — retention sweep at start: takes older than the window go,
  // keep-flagged and 'keep'-mode takes stay. Best-effort, never blocking.
  try {
    sweepMeetingAudio()
    // M4 — build (or backfill) the transcript FTS before the first Recall query.
    ensureSegmentRecall()
  } catch {
    /* a failed sweep costs disk, not correctness */
  }
  ipcMain.handle('workItems:classify', (_e, text: string) => classifyCapture(String(text ?? '')))
  // DEC-088 — the people scan alone, for MARKED captures (whose class the
  // preset table already decided — that path deliberately never classifies,
  // and this keeps it model-free while still suggesting workspace people).
  ipcMain.handle('workItems:scanPeople', (_e, text: string) =>
    extractPeople(String(text ?? ''), listPeopleDirectory())
  )
  // DEC-052 (Track D, tier 1) — the typed action ledger + the once-ever
  // pairing guard. Device-local observations; never rides sync.
  ensureSignalSchema()
  ipcMain.handle('signals:record', (_e, input: { kind: string; targetKind?: string; targetRef?: string; payload?: string }) =>
    recordSignal({
      kind: String(input?.kind ?? ''),
      targetKind: input?.targetKind ?? null,
      targetRef: input?.targetRef ?? null,
      payload: input?.payload ?? null
    })
  )
  ipcMain.handle('signals:list', (_e, sinceMs: number) => listSignals(Number(sinceMs) || 0))
  ipcMain.handle('signals:matchState', (_e, signalId: string, itemId: string) =>
    matchState(String(signalId), String(itemId))
  )
  ipcMain.handle('signals:markPrompted', (_e, signalId: string, itemId: string, confidence: number) =>
    markPrompted(String(signalId), String(itemId), Number(confidence) || 0)
  )
  ipcMain.handle('signals:outcome', (_e, signalId: string, itemId: string, outcome: string) =>
    recordSignalOutcome(String(signalId), String(itemId), String(outcome))
  )
  // DEC-052 (B3, intent mode) — pick + order the items an intent names. Pure
  // selection: placement and the preview-confirm stay in the renderer.
  ipcMain.handle('planner:selectItems', (_e, intent: string, candidates: unknown) =>
    selectItemsForPlan(
      String(intent ?? ''),
      Array.isArray(candidates)
        ? (candidates as Array<{ id?: unknown; title?: unknown; context?: unknown }>).map((c) => ({
            id: String(c.id ?? ''),
            title: String(c.title ?? ''),
            context: String(c.context ?? '')
          }))
        : []
    )
  )
  // DEC-026 (Δ6): the opt-in tidy proposal — gated on the deterministic
  // messiness test inside, null on any failure, never blocks a capture.
  ipcMain.handle('workItems:proposeCleanup', (_e, text: string, notes?: string) =>
    proposeCleanup(String(text ?? ''), notes ? String(notes) : undefined)
  )
  // Lifecycle L3: computed desk staleness — the Stale Desks widget's feed.
  ipcMain.handle('nodes:staleDesks', () => staleDesks())
  // The notification substrate (S4, §5): the one posting door. The renderer's
  // live banners post records-of-record through it; scheduled deliveries are
  // swept by the main scheduler.
  ipcMain.handle('notifications:post', (_e, input: PostInput) => postNotification(getDb(), input))
  // Internal seam (S2): the arrival router's channel into the same code path.
  ipcMain.handle('workItems:kindOf', (_e, id: string) => {
    const row = getDb().prepare('SELECT kind FROM nodes WHERE id = ?').get(id) as
      | { kind: string }
      | undefined
    return row?.kind ?? null
  })
  ipcMain.handle(
    'workItems:applySyncEvent',
    (
      _e,
      ev:
        | { type: 'create'; snapshot: Record<string, unknown>; orgId?: string | null }
        | { type: 'attr'; id: string; attr: string; value: unknown }
        | { type: 'trash'; id: string; trashed: boolean }
    ) =>
      // Always a CRDT-channel write: it never re-pushes (see asSyncApply).
      asSyncApply(() => {
        if (ev.type === 'create') return applyRemoteWorkItemSnapshot(ev.snapshot, ev.orgId ?? null)
        if (ev.type === 'attr') return applyRemoteWorkItemAttr(ev.id, ev.attr, ev.value)
        applyRemoteWorkItemTrash(ev.id, ev.trashed)
        return 'applied'
      })
  )
  ipcMain.handle('nodes:list', () => listNodes())
  ipcMain.handle('nodes:get', (_e, id: string) => getNode(id))
  ipcMain.handle('nodes:create', (_e, draft: NodeDraft, origin?: WriteOrigin) => {
    // Work_items never travel the nodes:* namespace (F008 one-code-path):
    // their creator is workItems:create (S3), which wraps the dedicated
    // db-module function. This protocol-boundary refusal is additional to
    // createNode's own capability/migration/scope gates.
    if (draft.kind === 'work_item') {
      throw new Error('work_item creation goes through workItems:create, not nodes:create')
    }
    // DEC-059 — createNode is idempotent by id: it returns the existing row
    // untouched when the id is already present, so a replayed create is a
    // no-op in the database. Ask what happened before claiming it happened.
    const preexisting = draft.id ? getNode(draft.id) : null
    const node = byOrigin(origin, () => createNode(draft))
    // Live projection: a real ObjectCreated Event on a real user action.
    // (Binary ternary is safe: work_item was refused above.)
    if (origin !== 'sync' && isRealCreate(preexisting)) {
      emitObjectEvent({
      eventType: node.kind === 'folder' ? 'RoomCreated' : 'DeskCreated',
      category: 'user',
      objectId: node.id,
      deskId: node.parentId ?? null,
      currentState: { title: node.title, kind: node.kind, importance: node.importance, status: node.status },
        changeSummary: `Created ${node.kind} "${node.title}"`
      })
      // You created it, so you have seen it: anchor the review point past the
      // creation event so a brand-new desk does not report itself as "changed
      // since your last visit". Later changes still surface honestly.
      ceMarkReviewed(node.id)
    }
    return node
  })
  ipcMain.handle('nodes:update', (_e, id: string, patch: NodePatch, origin?: WriteOrigin) => {
    const before = getNode(id)
    const node = byOrigin(origin, () => updateNode(id, patch))
    // DEC-059 — a write that changed nothing is not an update.
    if (origin !== 'sync' && node && stateChanged(before as never, node as never)) {
      emitObjectEvent({
        eventType: node.status === 'done' && before?.status !== 'done' ? 'DeskCompleted' : 'DeskUpdated',
        category: 'user',
        objectId: node.id,
        deskId: node.parentId ?? null,
        previousState: before ? { title: before.title, status: before.status, importance: before.importance } : undefined,
        currentState: { title: node.title, status: node.status, importance: node.importance },
        changeSummary: `Updated "${node.title}"`
      })
    }
    return node
  })
  // Trash surfacing (lifecycle L1): the Trash view's list + subtree restore.
  ipcMain.handle('nodes:listTrash', () => listTrash())
  ipcMain.handle('nodes:restoreTree', (_e, rootId: string) => restoreTree(rootId))
  // 4.3.55: what was deleted on another device, or by a collaborator, and reached
  // this device by sync (db/syncTrash.ts). A document's restore and purge keep what
  // documents:restore and documents:purge do for search and answers.
  ipcMain.handle('trash:listDeletedElsewhere', () => listDeletedElsewhere())
  ipcMain.handle('trash:restoreDeletedElsewhere', (_e, kind: DeletedElsewhereKind, id: string) => {
    const r = restoreDeletedElsewhere(kind, id)
    if (r.restored && kind === 'document') void embedDocument(id) // back into semantic search, best-effort
    return r
  })
  ipcMain.handle('trash:deleteForeverDeletedElsewhere', (_e, kind: DeletedElsewhereKind, id: string) => {
    const ok = deleteForeverDeletedElsewhere(kind, id)
    if (ok && kind === 'document') {
      deleteEmbedding('document', id)
      bumpAnswerCacheVersion() // the doc set changed: invalidate cached answers
      reindexDocumentChunks(id)
    }
    return ok
  })
  ipcMain.handle('nodes:delete', (_e, id: string, origin?: WriteOrigin) => {
    const before = getNode(id)
    const removed = byOrigin(origin, () => deleteNode(id))
    // DEC-059 — deleting an id that is already gone is not a transition.
    if (origin !== 'sync' && isRealDelete(before)) {
      emitObjectEvent({
        eventType: 'DeskDeleted',
        category: 'user',
        objectId: id,
        currentState: { title: before?.title ?? null, trashed: true },
        changeSummary: `Deleted "${before?.title ?? id}"`
      })
    }
    return removed
  })
  // DEC-021 (D2): the permanent-purge arm of the delete dialog. Refusals (C2
  // work_item root, D1 shared desk) throw typed errors the renderer surfaces.
  ipcMain.handle('nodes:deletePermanent', (_e, id: string) => {
    const before = getNode(String(id || ''))
    const result = deleteNodePermanent(String(id || ''))
    if (isRealDelete(before)) {
      emitObjectEvent({
        eventType: 'DeskDeleted',
        category: 'user',
        objectId: String(id || ''),
        currentState: { title: before?.title ?? null, trashed: false },
        changeSummary: `Permanently deleted "${before?.title ?? id}" (memory purged)`
      })
    }
    return result
  })
  ipcMain.handle('nodes:restore', (_e, ids: string[], origin?: WriteOrigin) => byOrigin(origin, () => restoreNodes(ids)))
  ipcMain.handle('nodes:moveToOrg', (_e, id: string, orgId: string, teamId?: string | null) =>
    moveNodeToOrg(String(id || ''), String(orgId || ''), teamId ?? null)
  )
  // User-driven desk relatedness (see db/nodeRelations.ts). The legacy table stays
  // the UI's source of truth; each edge is ALSO mirrored into the knowledge graph
  // as a confirmed Relationship so Context Health can propagate across it.
  ipcMain.handle('nodes:relate', (_e, a: string, b: string) => {
    relateNodes(a, b)
    mirrorUserRelation(a, b, plexiId(), 'user linked these desks')
    return listRelatedNodeIds(a)
  })
  ipcMain.handle('nodes:unrelate', (_e, a: string, b: string) => {
    unrelateNodes(a, b)
    unmirrorUserRelation(a, b)
    return listRelatedNodeIds(a)
  })
  ipcMain.handle('nodes:listRelated', (_e, id: string) => listRelatedNodeIds(id))

  // ── Context Engine read surface (live) ──────────────────────────────────
  // Confirmed relationship neighbours of an object — "surfaces with relations".
  ipcMain.handle('context:related', (_e, id: string) => ceRelatedObjectIds(id))
  // Per-(user, object) Context Health, honest against the user's last review point.
  // Per-(user, object) Context Health. Widgets are first-class objects too, so
  // this frames a widget that changed while away, not just a desk.
  ipcMain.handle('context:health', (_e, id: string) => objectHealth(id))
  ipcMain.handle('context:markReviewed', (_e, id: string) => {
    ceMarkReviewed(id)
    return true
  })
  // Decisions (spec §37). A human-owned Decision references Objects/Desks so a
  // later material change raises Decision Risk against them (the red widget frame
  // + desk decisions-at-risk). Creating one is the entry point that activates the
  // whole decision-risk surface.
  ipcMain.handle(
    'decisions:create',
    (_e, input: { title: string; decisionStatement?: string; relatedObjectIds?: string[]; affectedDeskIds?: string[] }) =>
      ceCreateDecision(input)
  )
  ipcMain.handle('decisions:list', () => ceListDecisions())
  ipcMain.handle('decisions:forObject', (_e, objectId: string) => ceDecisionsForObject(objectId))
  // Live risk report for the decisions panel: each live Decision with whether any
  // Object it references has a material change since review (so it is at risk).
  ipcMain.handle('decisions:withRisk', () => {
    return ceListDecisions()
      .filter((d) => d.state !== 'superseded' && d.state !== 'cancelled')
      .map((d) => {
        const riskyObjectIds = d.relatedObjectIds.filter((oid) => {
          const s = objectHealth(oid).state
          return s === 'attention-required' || s === 'decision-risk'
        })
        return { decision: d, atRisk: riskyObjectIds.length > 0, riskyObjectIds }
      })
  })
  ipcMain.handle('decisions:cancel', (_e, id: string) => {
    ceCancelDecision(id)
    return true
  })
  // Live catch-up Resume with an AI summary (degrades to deterministic without a key).
  ipcMain.handle('context:resumeSummary', (_e, deskId: string) => ceLiveResumeForDesk(deskId))
  ipcMain.handle(
    'nodes:move',
    (_e, id: string, newParentId: string | null, beforeId: string | null, origin?: WriteOrigin) =>
      byOrigin(origin, () => moveNode(id, newParentId, beforeId))
  )

  ipcMain.handle('widgets:get', (_e, id: string) => getWidget(id))
  ipcMain.handle('widgets:listByTask', (_e, taskId: string) => listWidgetsByTask(taskId))
  ipcMain.handle('widgets:listByKind', (_e, kind: Widget['kind']) => listWidgetsByKind(kind))
  ipcMain.handle('widgets:create', (_e, draft: WidgetDraft, origin?: WriteOrigin) => {
    const preexistingWidget = draft.id ? getWidget(draft.id) : null
    const widget = byOrigin(origin, () => createWidget(draft))
    // Widgets are first-class Context-Engine objects (PLX-APP-002): a real create
    // emits an Event on the widget's object id so its Context Health can be derived.
    // DEC-059 — createWidget is idempotent by id ("so a replayed/echoed create
    // never duplicates"); the event layer has to honour the same contract.
    if (origin !== 'sync' && isRealCreate(preexistingWidget)) {
      emitObjectEvent({
        eventType: 'WidgetCreated',
        category: 'user',
        objectId: widget.id,
        deskId: widget.taskId ?? null,
        currentState: { kind: widget.kind, title: widget.title ?? null },
        changeSummary: `Added ${widget.kind}${widget.title ? ` "${widget.title}"` : ''}`
      })
      // You created it, so you have seen it: baseline past the creation so a
      // brand-new widget does not report itself as "changed since your last visit".
      ceMarkReviewed(widget.id)
    }
    return widget
  })
  // Tolerant variant for auto-spawned chrome (minimap): no-op if the task is gone.
  // Chrome is not user content, so it emits no Object Event.
  ipcMain.handle('widgets:createOptional', (_e, draft: WidgetDraft) => createWidgetIfTaskExists(draft))
  ipcMain.handle('widgets:update', (_e, id: string, patch: WidgetPatch, origin?: WriteOrigin) => {
    const beforeWidget = getWidget(id)
    const widget = byOrigin(origin, () => updateWidget(id, patch))
    // Emit only for content-meaningful changes. Pure geometry/layout moves are not
    // "changed since your last visit" content and must never flood the log or
    // flicker a health frame on every drag.
    //
    // DEC-059 — the patch naming a field is not the same as the field changing.
    // A replay re-sends the content it already stored, so presence alone let one
    // sticky mint six identical Events inside 2ms. Check the outcome too.
    if (
      origin !== 'sync' &&
      widget &&
      ('content' in patch || 'title' in patch) &&
      stateChanged(beforeWidget as never, widget as never)
    ) {
      emitObjectEvent({
        eventType: 'WidgetUpdated',
        category: 'user',
        objectId: widget.id,
        deskId: widget.taskId ?? null,
        currentState: { kind: widget.kind, title: widget.title ?? null },
        changeSummary: `Updated ${widget.kind}${widget.title ? ` "${widget.title}"` : ''}`
      })
    }
    return widget
  })
  // `origin` distinguishes a user's delete from one applied by sync, exactly as
  // widgets:create/update and nodes:delete do. It was missing from the signature
  // while the body still read it, so EVERY delete threw "origin is not defined"
  // after the row had already been soft-deleted: the database lost the widget,
  // the renderer's await rejected, and the store therefore never pruned it — so
  // the widget stayed on screen and deleting appeared to do nothing.
  ipcMain.handle('widgets:delete', (_e, id: string, origin?: WriteOrigin) => {
    const before = getWidget(id)
    const removed = byOrigin(origin, () => deleteWidget(id))
    if (origin !== 'sync' && isRealDelete(before)) {
      emitObjectEvent({
        eventType: 'WidgetDeleted',
        category: 'user',
        objectId: id,
        deskId: before.taskId ?? null,
        currentState: { kind: before.kind, trashed: true },
        changeSummary: `Removed ${before.kind}${before.title ? ` "${before.title}"` : ''}`
      })
    }
    return removed
  })
  ipcMain.handle('widgets:restore', (_e, id: string, origin?: WriteOrigin) => byOrigin(origin, () => restoreWidget(id)))
  ipcMain.handle('widgets:bringToFront', (_e, id: string) => bringToFront(id))

  // Desk layout overlay (PLX-APP-010 / UX-032, ADR-0006). Per-(user, Desk,
  // device class) camera + selection, persisted and restored on Desk open. The
  // store lazily creates its own table; instantiate once against the app DB.
  ipcMain.handle('deskLayout:load', (_e, userId: string, deskId: string, deviceClass: DeviceClass) =>
    deskLayoutStore().load(userId, deskId, deviceClass)
  )
  ipcMain.handle('deskLayout:save', (_e, layout: DeskLayout) =>
    deskLayoutStore().save(layout, new Date().toISOString())
  )
  // The Workcentre dashboard for one Desk: a read-modify-write of only that field.
  ipcMain.handle('deskLayout:saveWorkcentre', (_e, userId: string, deskId: string, deviceClass: DeviceClass, workcentre: WorkcentreLayout) =>
    deskLayoutStore().saveWorkcentre(userId, deskId, deviceClass, workcentre, new Date().toISOString())
  )

  ipcMain.handle('widgetLinks:listByTask', (_e, taskId: string) => listLinksByTask(taskId))

  // Object counts for a set of desks, so search can tell same-named desks apart.
  ipcMain.handle('widgets:countsByTask', (_e, taskIds: string[]) => widgetCountsByTask(taskIds))

  // Public live desks — the web view of a desk. The renderer builds the
  // sanitized projection (src/renderer/src/lib/publicDeskProjection.ts); these
  // handlers get it to Signal and report what is actually live.
  ipcMain.handle('liveDesk:get', (_e, deskId: string) => liveDeskFor(deskId))
  ipcMain.handle('liveDesk:start', (_e, deskId: string, fromHandle?: string) =>
    createLiveDesk(deskId, fromHandle)
  )
  ipcMain.handle('liveDesk:publish', (_e, deskId: string, projection: unknown) =>
    publishProjection(deskId, projection)
  )
  // The desk itself behind a live link, for the full web app (livePublisher
  // publishLiveBundle). Packed as a "desk they can use" link packs it
  // (shares:buildDeskBundle), with the sender's saved presentation -- but for
  // anyone, without signing in: private work widgets go as placeholders, as
  // the live view has always shown them (deskBundle.ts publicWidgetRow).
  ipcMain.handle('liveDesk:publishBundle', async (_e, deskId: string, presentation?: SharePresentationRequest) => {
    const id = String(deskId || '')
    try {
      const resolved = presentation ? await resolvePresentation(id, presentation) : null
      const bundle = await buildDeskBundle(id, { audience: 'public', ...(resolved ? { presentation: resolved.input } : {}) })
      return await publishLiveBundle(id, JSON.stringify(bundle))
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  })
  ipcMain.handle('liveDesk:uploadAsset', (_e, deskId: string, assetId: string, mime: string, bytes: Uint8Array) =>
    uploadLiveAsset(deskId, assetId, mime, bytes)
  )
  ipcMain.handle('liveDesk:setPaused', (_e, deskId: string, paused: boolean) =>
    setLivePaused(deskId, paused)
  )
  ipcMain.handle('liveDesk:stop', (_e, deskId: string) => stopLiveDesk(deskId))
  // The renderer reports each publishing decision, including the decision not
  // to publish, so "nothing happened" is distinguishable from "nothing ran".
  // Main announces which desks are published, rather than the renderer asking.
  //
  // The renderer used to pull this with an invoke, and that invoke stopped
  // settling -- neither resolving nor rejecting -- which disabled publishing
  // completely and silently, because every branch that would have reported the
  // problem was downstream of the call that hung. Announcing removes the
  // request from the critical path: the renderer only has to listen, and a
  // missed broadcast is corrected by the next one.
  const announceLiveDesks = (): void => {
    try {
      const rows = allLiveDesks().map((d) => ({
        deskId: String(d.deskId),
        token: String(d.token),
        revision: Number(d.revision),
        lastPublishedAt: d.lastPublishedAt === null ? null : Number(d.lastPublishedAt),
        lastError: d.lastError === null ? null : String(d.lastError),
        paused: Boolean(d.paused),
        createdAt: Number(d.createdAt)
      }))
      for (const w of BrowserWindow.getAllWindows()) {
        if (!w.isDestroyed()) w.webContents.send('liveDesk:desks', rows)
      }
    } catch {
      /* a desk index that cannot be read is not a reason to stop announcing */
    }
  }
  setInterval(announceLiveDesks, 15_000)
  setTimeout(announceLiveDesks, 4_000)

  // Record at startup that the app is up and how many desks are published.
  // Publishing is otherwise invisible until something goes wrong, and "the app
  // never looked" and "the app looked and decided not to" are different faults.
  try {
    for (const d of allLiveDesks()) noteCheck(d.deskId, `main: app started, ${allLiveDesks().length} live`)
  } catch {
    /* a desk index that cannot be read is not a reason to fail startup */
  }

  ipcMain.handle('liveDesk:note', (_e, deskId: string, skip: string | null) => {
    noteCheck(deskId, skip)
    return { ok: true }
  })


  // Share-link CRUD
  ipcMain.handle('shares:listAll', () => listAllShareLinks())
  ipcMain.handle(
    'shares:create',
    (
      _e,
      input: {
        token: string
        kind: 'folder' | 'task' | 'widget'
        entityId: string
        label: string
        scope: 'view' | 'copy'
        expiresAt: number | null
        createdBy?: string | null
      }
    ) => createShareLink(input)
  )
  ipcMain.handle('shares:revoke', (_e, id: string) => revokeShareLink(id))
  ipcMain.handle('shares:setScope', (_e, id: string, scope: 'view' | 'copy') => setShareLinkScope(id, scope))
  ipcMain.handle('shares:delete', (_e, id: string) => deleteShareLink(id))
  // "Shared with me" inbox
  ipcMain.handle('shares:inbox', () => listSharedWithMe())
  ipcMain.handle(
    'shares:accept',
    (
      _e,
      input: {
        token: string
        kind: 'folder' | 'task' | 'widget'
        snapshot: unknown
        fromHandle: string
        scope: 'view' | 'copy'
      }
    ) => acceptShare(input)
  )
  ipcMain.handle('shares:removeInbox', (_e, id: string) => removeSharedItem(id))

  // Account session — load/save/clear via main-process safeStorage. The
  // renderer never sees the encryption key or the file path. Skipped is
  // a separate boolean used by the launch modal to remember "user
  // dismissed me" between launches.
  ipcMain.handle('account:load', () => ({ ...loadAccountState(), anonymousAllowed: anonymousLaunchAllowed() }))
  // Signing in with no server (db/offlineSignIn.ts): the last online sign-in
  // here leaves a keychain-encrypted scrypt verifier; offline, the password
  // typed is checked against it. Nobody gets in without one.
  ipcMain.handle('account:offlineSignInEmail', () => offlineSignInEmail())
  ipcMain.handle('account:rememberOfflineSignIn', (_e, email: string, password: string) =>
    rememberOfflineSignIn(String(email ?? ''), String(password ?? '')).catch(() => false)
  )
  ipcMain.handle('account:verifyOfflineSignIn', (_e, email: string, password: string) =>
    verifyOfflineSignIn(String(email ?? ''), String(password ?? '')).catch(() => false)
  )
  ipcMain.handle(
    'account:saveSession',
    (_e, input: { token: string; email: string | null }) =>
      saveSession(input.token, input.email)
  )
  ipcMain.handle('account:clearSession', () => {
    // A signed-out app must not keep showing (or spending against) the last
    // account's balance, plan or refusal.
    resetCreditCache()
    invalidateCreditClient()
    return clearSession()
  })
  ipcMain.handle('account:setSkipped', (_e, skipped: boolean) => setSkipped(skipped))
  // Desk-browser notifications, per site (webNotifications.ts).
  ipcMain.handle('webNotifications:get', (_e, url: string) => (typeof url === 'string' ? siteNotificationsAllowed(url) : false))
  ipcMain.handle('webNotifications:set', (_e, url: string, on: boolean) =>
    typeof url === 'string' ? setSiteNotifications(url, on === true) : false
  )
  // Settings > Account > Download my data: the renderer fetches the server's
  // ZIP (it holds the session token) and this saves it where the person picks.
  ipcMain.handle('account:saveExport', async (_e, bytes: Uint8Array, fileName: string) => {
    const parent = BrowserWindow.getFocusedWindow()
    const safe = String(fileName || '').replace(/[^A-Za-z0-9._-]/g, '') || 'plexiidesk-data.zip'
    const opts = {
      title: 'Save your PlexiiDesk data',
      defaultPath: pathJoin(app.getPath('downloads'), safe.endsWith('.zip') ? safe : `${safe}.zip`),
      filters: [{ name: 'ZIP archive', extensions: ['zip'] }]
    }
    const { canceled, filePath } = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts)
    if (canceled || !filePath) return { ok: false as const, canceled: true as const }
    try {
      await writeFile(filePath, Buffer.from(bytes))
      return { ok: true as const, path: filePath }
    } catch (e) {
      return { ok: false as const, error: (e as Error).message }
    }
  })

  // Stream Deck — single execute endpoint takes any action (single or
  // multi-step) and runs it. Returns {ok, error?} for the renderer to
  // surface on the button.
  ipcMain.handle(
    'streamdeck:execute',
    (_e, action: StreamDeckAction): Promise<ExecuteResult> => executeAction(action)
  )
  // Lets the renderer ask "are we trusted for accessibility right now?"
  // Used so the dialog can stop nagging once the user has flipped the
  // toggle in System Settings, without requiring a restart.
  ipcMain.handle('streamdeck:checkAccessibility', () => {
    if (process.platform !== 'darwin') return true
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { systemPreferences } = require('electron')
      return systemPreferences.isTrustedAccessibilityClient(false)
    } catch {
      return false
    }
  })
  // Triggers macOS's NATIVE accessibility permission prompt. This is the
  // canonical way every Mac app gets accessibility — passing `true`
  // makes macOS itself show the standard system dialog with a working
  // "Open System Settings" button that goes to the exact right pane.
  // No URL scheme guessing, no password manager hijack risk. The dialog
  // only shows once per app launch and only if not already trusted, so
  // the renderer should call this ONCE when the user clicks "Open
  // System Settings" — after that, falls back to opening Settings
  // manually if the user dismissed it.
  ipcMain.handle('streamdeck:promptAccessibility', () => {
    if (process.platform !== 'darwin') return true
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { systemPreferences } = require('electron')
      return systemPreferences.isTrustedAccessibilityClient(true)
    } catch {
      return false
    }
  })
  // Bulletproof: open System Settings (or System Preferences) by app
  // name with NO URL scheme involved. No deep-linking, no password
  // manager hijack, no pane id guessing. The user navigates manually
  // using the modal's instructions.
  ipcMain.handle('streamdeck:openSettingsApp', () => openSettingsAppPlain())
  // Reveal the running app's .app bundle in Finder so the user can
  // drag it into the Accessibility list. In dev mode this is
  // Electron.app; in production it's PlexiDesk.app.
  ipcMain.handle('streamdeck:revealAppInFinder', () => revealAppBundleInFinder())
  // Universal SpeedDeck — same buttons across every task, every folder.
  // The renderer reads on widget mount and writes on every edit; this
  // way every SpeedDeck widget set to "Universal" scope shares the
  // same persistent deck.
  ipcMain.handle('speeddeck:loadUniversal', () => loadUniversalDeck())
  ipcMain.handle('speeddeck:saveUniversal', (_e, json: string) =>
    saveUniversalDeck(json)
  )

  ipcMain.handle(
    'widgetLinks:create',
    (_e, sourceWidgetId: string, targetWidgetId: string, taskId: string, type?: WireType, id?: string) => {
      const link = createLink(sourceWidgetId, targetWidgetId, taskId, type ?? 'context', id)
      // A link the user drew IS a relationship: mirror it into the graph as a
      // confirmed RelatedTo, so the connection feeds context.related, decision-risk
      // propagation and Assemble's related-surfacing (widget-link-owner approved,
      // all wire types). Idempotent; self-loops already blocked by createLink.
      if (link) {
        mirrorUserRelation(link.sourceWidgetId, link.targetWidgetId, link.id, 'user linked these work widgets')
      }
      return link
    }
  )
  // updateLink only changes wire behaviour (enable/disable/retype); the
  // relationship exists as long as the link does, so the mirror is untouched here.
  ipcMain.handle('widgetLinks:update', (_e, id: string, patch: WireUpdate) =>
    updateLink(id, patch)
  )
  ipcMain.handle('widgetLinks:delete', (_e, id: string) => {
    const link = getLink(id)
    const ok = deleteLink(id)
    // Remove the mirrored relationship only when no other link still connects the
    // pair in EITHER direction (widget_links allows independent A->B and B->A).
    if (link) {
      const a = link.sourceWidgetId
      const b = link.targetWidgetId
      const stillLinked = listLinksByTask(link.taskId).some(
        (l) =>
          (l.sourceWidgetId === a && l.targetWidgetId === b) ||
          (l.sourceWidgetId === b && l.targetWidgetId === a)
      )
      if (!stillLinked) unmirrorUserRelation(a, b)
    }
    return ok
  })
  // Wire run history — durable before/after of every reactive-wire write, so the
  // user can see what an automation did and revert it (the trust layer).
  ipcMain.handle('wireRuns:record', (_e, input: WireRunInput) => recordWireRun(input))
  ipcMain.handle('wireRuns:listByWire', (_e, wireId: string, limit?: number) =>
    listWireRunsByWire(wireId, limit)
  )
  // Outbound webhook POST (Lever 3, Phase 0). Runs in main so there's no CORS and
  // the desk's data goes straight out to the user's URL. https/http only; bounded
  // by a timeout so a dead endpoint can't hang a wire. Returns an honest result —
  // never a fabricated success — so the wire's run status reflects reality.
  ipcMain.handle(
    'webhooks:send',
    async (
      _e,
      input: { url: string; method?: string; body?: string; contentType?: string }
    ): Promise<{ ok: boolean; status?: number; error?: string }> => {
      const url = (input.url ?? '').trim()
      if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Enter a valid http(s) URL.' }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      try {
        const res = await fetch(url, {
          method: input.method?.toUpperCase() === 'PUT' ? 'PUT' : 'POST',
          headers: { 'content-type': input.contentType || 'application/json' },
          body: input.body ?? '',
          signal: controller.signal
        })
        return { ok: res.ok, status: res.status, error: res.ok ? undefined : `HTTP ${res.status}` }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        return { ok: false, error: controller.signal.aborted ? 'Request timed out.' : msg }
      } finally {
        clearTimeout(timer)
      }
    }
  )
  // One-time-ish: mirror widget links that existed before links fed the graph, so
  // historical connections also surface as related. Idempotent, non-fatal.
  ceBackfillWidgetLinkRelations()

  // Desk time-travel snapshots.
  ipcMain.handle('snapshots:create', (_e, taskId: string, label?: string) =>
    createSnapshot(taskId, listWidgetsByTask(taskId), label ?? '')
  )
  ipcMain.handle('snapshots:list', (_e, taskId: string) => listSnapshots(taskId))
  ipcMain.handle('snapshots:get', (_e, id: string) => getSnapshot(id))
  ipcMain.handle('snapshots:restore', (_e, id: string) => restoreSnapshot(id))
  ipcMain.handle('snapshots:branch', (_e, id: string, title: string) => branchSnapshot(id, title))

  // Live wires: run a transform wire. Reads the source + target content in
  // main (avoids shipping large documents over IPC twice) and returns the
  // plain-text result for the renderer to write into the target.
  ipcMain.handle(
    'wires:runTransform',
    async (_e, sourceId: string, targetId: string, verb: string, liveText?: string) => {
      const source = getWidget(sourceId)
      const target = getWidget(targetId)
      if (!source || !target) {
        return { ok: false, error: 'A wired work widget no longer exists.' }
      }
      // Resolve the source to real content (an agent feeds its output; a browser
      // contributes its LIVE page text if supplied, else a server-side fetch).
      const described = await describeWidgetForAgent(source, liveText)
      return runTransformWire({
        sourceContent: described.content,
        verb,
        targetCurrentContent: target.content ?? ''
      })
    }
  )

  // Desk agents: gather the agent's wired inputs (widgets wired INTO it) in
  // main and run the standing instruction over them. Returns plain-text output
  // for the renderer to log on the agent widget. An agent wired in contributes
  // its latest OUTPUT as the input (so agents can pipeline into each other).
  ipcMain.handle(
    'agents:run',
    async (
      _e,
      agentId: string,
      taskId: string,
      instruction: string,
      liveInputs?: Record<string, string>,
      persona?: string,
      browserWcId?: number
    ) => {
      const links = listLinksByTask(taskId)
      const inputWidgets = links
        .filter((l) => l.targetWidgetId === agentId)
        .map((l) => getWidget(l.sourceWidgetId))
        .filter((w): w is NonNullable<ReturnType<typeof getWidget>> => !!w && !w.archived)
      // Resolve each input to real, readable content. A browser uses its LIVE
      // rendered text when the renderer supplied it (so logged-in pages work),
      // else a server-side fetch; a table becomes its rows, etc.
      const inputs = await Promise.all(
        inputWidgets.map((w) => describeWidgetForAgent(w, liveInputs?.[w.id]))
      )
      // Where this agent's output is auto-delivered + the FORMAT each target
      // expects, so the agent produces the right shape and doesn't ask the user
      // for "access" to write the linked page/note/table/field.
      const outputWidgets = links
        .filter((l) => l.sourceWidgetId === agentId)
        .map((l) => getWidget(l.targetWidgetId))
        .filter((w): w is NonNullable<ReturnType<typeof getWidget>> => !!w && !w.archived)
      // The agent's CONFIGURED destination counts as an output even when no wire
      // points at it. Without this the model is never told the format the target
      // actually needs, and writes prose into a table or an outline into a field.
      // A destination is a stronger statement of intent than a wire, so it is
      // included whether or not the two agree.
      try {
        const self = getWidget(agentId)
        const destId = self?.content
          ? (JSON.parse(self.content) as { destinationWidgetId?: string | null }).destinationWidgetId
          : null
        if (destId && !outputWidgets.some((w) => w.id === destId)) {
          const dest = getWidget(destId)
          if (dest && !dest.archived) outputWidgets.push(dest)
        }
      } catch {
        // A malformed agent config must not stop the run; it simply contributes
        // no destination.
      }
      const outputs = outputWidgets.map((w) => ({
        kind: w.kind,
        title: w.title ?? '',
        format: outputFormatHint(w)
      }))
      // Build the ACTIONABLE WIDGETS block: the real ids (and, for tables, the
      // schema + a sample of row ids) of every widget wired to this agent, so it
      // can propose precise changes (set a cell, add a row, update a note, edit a
      // doc) that come back as review cards. Only these ids are offered.
      const actionable = [...inputWidgets, ...outputWidgets]
      const seenIds = new Set<string>()
      const actionParts: string[] = []
      for (const w of actionable) {
        if (seenIds.has(w.id)) continue
        seenIds.add(w.id)
        let line = `- widgetId=${w.id} kind=${w.kind}${w.title ? ` "${w.title}"` : ''}`
        if (w.kind === 'table' && w.content) {
          const t = getTable(w.content)
          if (t) {
            const cols = t.schema.columns.map((c) => `${c.label}(id:${c.id},${c.type})`).join(', ')
            line += `\n    tableId=${w.content} columns=[${cols}]`
            const rows = listRows(w.content).slice(0, 12)
            if (rows.length > 0) {
              const firstCol = t.schema.columns[0]?.id
              const sample = rows
                .map(
                  (r) =>
                    `${r.id}="${String((firstCol && (r.cells as Record<string, unknown>)[firstCol]) ?? '').slice(0, 24)}"`
                )
                .join(', ')
              line += `\n    rowIds: ${sample}`
            }
          }
        } else if ((w.kind === 'doc' || w.kind === 'sheet' || w.kind === 'slides' || w.kind === 'map') && w.content) {
          line += `\n    documentId=${w.content}`
        }
        actionParts.push(line)
      }
      // Only enable action-proposals for non-browser agents (browser agents stay
      // research-and-report) and only when there is something real to act on.
      const actionContext = !browserWcId && actionParts.length > 0 ? actionParts.join('\n') : undefined
      const result = await runDeskAgent({ instruction, inputs, persona, browserWcId, outputs, actionContext })

      // Record the run so a desk agent has a history like every other agent
      // surface. Until now runDeskAgent recorded nothing at all: the 21 agent
      // widgets on a real workspace had no invocation rows, which meant their
      // proposals could not be attributed and agents:recordOutcome had no id to
      // record against — the learning loop could not close by construction.
      //
      // Only runs that PROPOSE something are recorded. A research-and-report run
      // has no outcome to learn from, and a row per idle run would bury the ones
      // that matter.
      if (result.ok && result.proposals && result.proposals.length > 0) {
        try {
          const agentWidget = getWidget(agentId)
          const agentName = agentWidget?.title?.trim() || 'Desk agent'
          // Stable across renames (the widget id) but readable when it has a
          // title, mirroring how file-based agents derive a slug from filename.
          const slug =
            agentName
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || `desk-agent-${agentId}`
          const desk = listNodes().find((n) => n.id === taskId)
          const record = recordInvocation({
            agentSlug: slug,
            agentName,
            nodeId: taskId,
            nodeLabel: desk?.title ?? '',
            rootPath: [],
            reply: result.output ?? '',
            proposals: result.proposals,
            conversationKey: `${taskId}:${agentId}`
          })
          return { ...result, invocationId: record.id, agentSlug: slug }
        } catch (err) {
          // History is observability, never the run itself: a failure to record
          // must not lose the user their agent's output.
          console.error('[agents] could not record desk-agent invocation:', err)
        }
      }
      return result
    }
  )

  ipcMain.handle('agents:designProfile', (_e, description: string) =>
    designAgentProfile(description)
  )

  // Dev metrics — per-process RAM + CPU for the whole Electron app, so the perf
  // overlay can show exactly what each browser process costs.
  ipcMain.handle('metrics:get', () => {
    return app.getAppMetrics().map((m) => ({
      pid: m.pid,
      // 'Browser' is the main process; 'Tab' is a renderer (the main window AND
      // each <webview>); plus GPU / Utility / etc.
      type: m.type,
      name: m.name ?? '',
      cpu: Math.round((m.cpu?.percentCPUUsage ?? 0) * 10) / 10,
      // workingSetSize is in KB → MB.
      memMB: Math.round((m.memory?.workingSetSize ?? 0) / 1024)
    }))
  })

  // Map every live webContents to the OS process it runs in, so the overlay can
  // label each renderer ('Tab') row with the widget that owns it. app.getAppMetrics
  // gives RAM/CPU keyed by OS pid; webContents.getOSProcessId() is the bridge.
  // The renderer joins osPid → process row, and webContentsId → widget via the
  // webview registry. type 'window' is the app's own UI window.
  ipcMain.handle('metrics:webContents', () => {
    return allWebContents.getAllWebContents().map((wc) => {
      let osPid = 0
      let title = ''
      let url = ''
      try {
        osPid = wc.getOSProcessId()
      } catch {
        /* process gone */
      }
      try {
        title = wc.getTitle()
      } catch {
        /* destroyed */
      }
      try {
        url = wc.getURL()
      } catch {
        /* destroyed */
      }
      return { webContentsId: wc.id, osPid, type: wc.getType(), title, url }
    })
  })

  // Inspect what a widget contributes when wired into an agent — for a portal,
  // its aggregated desk(s). Powers tests + a future "preview feed" affordance.
  ipcMain.handle('agents:previewInput', async (_e, widgetId: string) => {
    const w = getWidget(widgetId)
    if (!w) return { content: '' }
    const d = await describeWidgetForAgent(w)
    return { kind: d.kind, content: d.content }
  })

  ipcMain.handle('templates:list', () => listTemplates())
  ipcMain.handle(
    'templates:createFromTask',
    (
      _e,
      taskId: string,
      name: string,
      description?: string,
      widgetIds?: string[]
    ) => createTemplateFromTask(taskId, name, description, widgetIds)
  )
  ipcMain.handle('templates:delete', (_e, id: string) => deleteTemplate(id))

  // Saved snippets. The author is the signed-in email, which is all the main
  // process has to identify a user locally; anonymous workspaces save with a
  // null author, which is the normal local-first case and not an error.
  ipcMain.handle('snippets:list', (_e, query?: SnippetQuery) => listSnippets(query ?? {}))
  ipcMain.handle('snippets:get', (_e, id: string) => getSnippet(id))
  ipcMain.handle('snippets:create', (_e, draft: SnippetDraft) => createSnippet(draft, accountEmail()))
  ipcMain.handle('snippets:update', (_e, id: string, patch: SnippetPatch) => {
    const res = updateSnippet(id, patch)
    // Only on a real write. A refused update (empty body, missing snippet)
    // must not make every live instance re-resolve for nothing.
    if (res.ok) notifySnippetChanged(id)
    return res
  })
  ipcMain.handle('snippets:delete', (_e, id: string) => {
    const res = deleteSnippet(id)
    // A delete matters as much as an edit: live instances must switch to their
    // missing state rather than keep showing content that is gone.
    if (res.ok) notifySnippetChanged(id)
    return res
  })
  ipcMain.handle('snippets:recordUse', (_e, id: string) => {
    recordSnippetUse(id)
    return { ok: true }
  })
  ipcMain.handle('snippets:fork', (_e, id: string) => forkSnippet(id, accountEmail()))
  // Every flavour a cross-app paste can use (⌘V and right-click › Paste in the office apps).
  ipcMain.handle('snippets:readClipboard', () => readAppClipboard())

  ipcMain.handle('chat:send', (_e, req: ChatRequest) => {
    recordAiCall()
    return sendChat(withWebSearchOptIn(req))
  })
  // One step of the autonomous agent loop. Stateless: the renderer drives the
  // rounds (applies actions, builds observations, calls again). Each round is a
  // real model call, so it counts as an AI call.
  ipcMain.handle(
    'agent:step',
    (
      _e,
      input: {
        goal: string
        taskId: string | null
        systemPrompt?: string
        messages: Array<{ role: 'user' | 'assistant'; content: string }>
        priorFailedCount?: number
        context?: string
      }
    ) => {
      recordAiCall()
      return runAgentStep(input)
    }
  )
  // Self-verification of a completed run: judge whether the goal was met given
  // only what was applied. One model call, so it counts as an AI call.
  ipcMain.handle('agent:verify', (_e, input: { goal: string; applied: string }) => {
    recordAiCall()
    return verifyAgentGoal(input)
  })
  // Self-building memory: list / remember (manual) / forget, plus a local-model
  // backfill over documents. Extraction is local (no cloud call), so it does not
  // count as an AI call.
  ipcMain.handle('memory:list', () => listMemories())
  ipcMain.handle('memory:remember', (_e, input: { kind: MemoryKind; text: string; subject?: string; due?: string }) =>
    addMemory({ ...input, source: 'user', confidence: 1 })
  )
  ipcMain.handle('memory:forget', (_e, id: string) => forgetMemory(id))
  ipcMain.handle('memory:extractDocuments', () => extractMemoryFromDocuments())
  // Streaming variant — retrieval, reply and each prepared action arrive on a
  // per-request channel `chat:stream:<reqId>` so the assistant can show the work
  // as it happens. Caller mints the reqId. `chat:send` above is untouched and
  // stays the fallback for every other caller.
  // Live model streams by requestId, so the composer's Stop button can abort
  // the one it started. Entries live exactly as long as their stream.
  const liveChatAborts = new Map<string, () => void>()
  ipcMain.handle('chat:cancelStream', (_e, requestId: string): { ok: boolean } => {
    const abort = liveChatAborts.get(requestId)
    if (abort) abort()
    return { ok: Boolean(abort) }
  })
  ipcMain.handle(
    'chat:sendStream',
    async (e, input: ChatRequest & { requestId: string }): Promise<{ ok: boolean }> => {
      recordAiCall()
      const channel = `chat:stream:${input.requestId}`
      const sender = e.sender
      const send = (type: string, payload?: unknown): void => {
        if (sender.isDestroyed()) return
        sender.send(channel, { type, payload })
      }
      // Forward the WHOLE request rather than re-listing its fields. The old
      // hand-built object silently dropped `mentions` and `includeMemory` —
      // every @-reference and the memory block were lost on the streaming
      // path (the normal one), while the non-streaming fallback passed them
      // through, so the two paths disagreed. Spreading also means the next
      // field added to ChatRequest cannot go missing here again.
      const { requestId: _requestId, ...chatReq } = input
      try {
        await sendChatStream(
          withWebSearchOptIn(chatReq),
          {
            onMentions: (m) => send('mentions', m),
            onSources: (t) => send('sources', t),
            onReply: (text) => send('reply', text),
            onReplyDelta: (text) => send('reply-delta', text),
            onActivity: (a) => send('activity', a),
            onTool: (tool) => send('tool', tool),
            onQuestion: (q) => send('question', q),
            onError: (err) => send('error', err),
            onComplete: (resp) => send('complete', resp)
          },
          { onAbortReady: (abort) => liveChatAborts.set(input.requestId, abort) }
        )
      } finally {
        liveChatAborts.delete(input.requestId)
      }
      return { ok: true }
    }
  )
  ipcMain.handle('chat:hasApiKey', () => Boolean(resolveAnthropicKey()))
  // Daily standup: the assistant catch-up duo (Work-Completed look-back woven with
  // the brief look-forward) into one narrative. The caller passes the synced-per-user
  // cursor and persists the returned toCursor. Read-only + honest-degrading.
  ipcMain.handle(
    'assistant:standup',
    async (_e, input: { sinceCursor: number; scope: 'personal' | 'team'; organisationId?: string | null }) => {
      recordAiCall()
      return runStandup(input)
    }
  )
  // Save a meeting to the OS default calendar (Apple Calendar / Outlook) by
  // writing a standards .ics and opening it — the universal "add to calendar".
  // Google users use the web URL the renderer builds separately.
  ipcMain.handle(
    'calendar:addMeetingIcs',
    async (_e, ev: { roomId: string; title: string; startMs: number; durationMin: number }) => {
      try {
        const joinUrl = `haptyx://meet?room=${encodeURIComponent(ev.roomId)}`
        const ics = buildMeetingIcs({
          uid: `${ev.roomId}@plexidesk`,
          title: ev.title,
          startMs: ev.startMs,
          durationMin: ev.durationMin,
          joinUrl
        })
        const file = pathJoin(app.getPath('temp'), `plexi-meeting-${ev.roomId.replace(/[^a-z0-9]/gi, '')}.ics`)
        await writeFile(file, ics, 'utf8')
        const err = await electronShell.openPath(file)
        if (err) return { ok: false, error: err }
        return { ok: true }
      } catch (e) {
        return { ok: false, error: (e as Error).message }
      }
    }
  )
  // The desk hello: sent with no click, so it waits for Background AI tasks
  // unless the person asked for it (deskWelcomeGate.ts).
  ipcMain.handle('chat:proactiveWelcome', (_e, taskId: string, opts?: ProactiveWelcomeOpts) =>
    proactiveWelcome(taskId, opts)
  )
  ipcMain.handle('resume:generate', (_e, taskId: string) => {
    recordAiCall()
    return generateResume(taskId)
  })
  ipcMain.handle('setup:suggest', (_e, taskId: string, opts?: AiResearchOpts) => {
    recordAiCall()
    return suggestSetupWidgets(taskId, opts)
  })
  ipcMain.handle(
    'setup:buildFromPrompt',
    (_e, input: { prompt: string; taskId: string | null } & AiResearchOpts) => {
      recordAiCall()
      return buildFromPrompt(input)
    }
  )
  // The context cards (ADR-0011). Read-only and local: it scores what is on
  // the desk and in Files against the prompt and DESCRIBES it. Nothing is
  // sent anywhere by this call — the ids the user then adds travel on the
  // next AI call, and only those are assembled into text.
  ipcMain.handle(
    'ai:proposeContext',
    (_e, input: { prompt: string; taskId: string | null }) => proposeContext(input)
  )
  ipcMain.handle('livingPage:regenerate', (_e, widgetId: string) => {
    recordAiCall()
    return regenerateLivingPage(widgetId)
  })
  ipcMain.handle('ai:suggestPageContent', (_e, prompt: string) => {
    recordAiCall()
    return suggestPageContent(prompt)
  })
  // In-editor document AI: formatted insert + selection rewrite.
  ipcMain.handle('ai:suggestDocContent', (_e, input: { prompt: string }) => {
    recordAiCall()
    return suggestDocContent(input)
  })
  ipcMain.handle('ai:rewriteSelection', (_e, input: { text: string; instruction: string }) => {
    recordAiCall()
    return rewriteSelection(input)
  })
  // The model's half of the design advisor. The brief is facts the renderer
  // measured, not the document; main builds the prompt from it.
  ipcMain.handle('ai:designAdvice', (_e, input: { brief: DesignBrief }) => {
    recordAiCall()
    return designAdvice(input)
  })

  // ── Office interop for the document editor (.docx / PDF / image) ───────────
  ipcMain.handle('office:importDocx', () => importDocx())
  ipcMain.handle('design:generateImage', (_e, input: { prompt: string; width?: number; height?: number }) => generateImage(input))
  // Desk-facing variant: stores the result in the files store and returns its id,
  // so a widget carries a short reference rather than megabytes of base64 through
  // sync. See generateImageToFile for why the two differ.
  ipcMain.handle('image:generateToFile', (_e, input: { prompt: string; width?: number; height?: number }) =>
    generateImageToFile(input)
  )

  // ── Custom widgets: the user describes a tool, the model writes it ─────────
  // Generation is the only one of these that costs anything, so it is the only
  // one that calls recordAiCall(). The library operations are local reads and
  // writes against the user's own saved work.
  ipcMain.handle(
    'customWidget:generate',
    (_e, input: { spec: string; currentCode?: string; net?: boolean; width?: number; height?: number }) => {
      recordAiCall()
      return generateCustomWidget(input)
    }
  )
  ipcMain.handle('customWidget:name', (_e, input: { spec: string }) => {
    recordAiCall()
    return nameCustomWidget(input)
  })
  ipcMain.handle('customWidget:list', () => listCustomWidgets(getDb()))
  ipcMain.handle('customWidget:get', (_e, id: string) => getCustomWidget(getDb(), id))
  ipcMain.handle(
    'customWidget:save',
    (
      _e,
      input: {
        id?: string
        name: string
        spec: string
        code: string
        icon?: string
        net?: boolean
        width?: number
        height?: number
      }
    ) => saveCustomWidget(getDb(), input)
  )
  ipcMain.handle('customWidget:delete', (_e, id: string) => deleteCustomWidget(getDb(), id))
  ipcMain.handle('customWidget:markUsed', (_e, id: string) => {
    markCustomWidgetUsed(getDb(), id)
    return { ok: true }
  })
  ipcMain.handle('design:export', (_e, input: { design: DesignBody; title: string; format: 'png' | 'pdf' }) => exportDesign(input))
  // The argument type is written inline rather than as Parameters<typeof …> so
  // the generated IPC contract registry can derive a real shape for it.
  ipcMain.handle('draw:export', (_e, input: { draw: DrawBody; title: string; format: 'png' | 'svg' | 'pdf'; scope?: 'artboard' | 'each' | 'canvas' | 'pages'; artboardId?: string }) => exportDraw(input))
  // PlexiiDraw: describe it and the model draws it. Vector art comes back as a
  // scene that compiles to Draw's own editable objects (shared/draw/generate),
  // so this returns the SCENE and the renderer previews it before anything is
  // applied — generated work is never dropped into someone's drawing unseen.
  ipcMain.handle('draw:generate', (_e, input: DrawGenerateInput) => {
    recordAiCall()
    return generateDrawScene(input)
  })
  ipcMain.handle('draw:pickImportFiles', (_e, input: { purpose: 'place' | 'open' | 'import' | 'replace' }) => pickDrawImportFiles(input))
  ipcMain.handle('draw:pdfPage', (_e, input: { bytes: Uint8Array; page?: number }) => renderDrawPdfPage(input))
  ipcMain.handle('draw:clipboardWrite', (_e, input: { json: string; svg: string; png?: string; pngScale: number; svgAsText?: boolean }) => writeDrawClipboard(input))
  ipcMain.handle('draw:clipboardRead', () => readDrawClipboard())
  ipcMain.handle('map:export', (_e, input: Parameters<typeof exportMap>[0]) => exportMap(input))
  ipcMain.handle('map:import', () => importVsdx())
  ipcMain.handle('design:planLayout', (_e, input: { outline: Array<{ i: number; kind: string; words: number; preview: string }>; styles: Array<{ id: string; name: string; blurb: string; columns: number }>; page: { width: number; height: number; label: string } }) =>
    planDesignLayout(input)
  )
  ipcMain.handle('design:searchPhotos', (_e, input: { query: string; perPage?: number }) => searchStockPhotos(input))
  ipcMain.handle('design:fetchImage', (_e, input: { url: string }) => fetchImageDataUrl(input))
  ipcMain.handle('design:removeBackground', (_e, input: { dataUrl: string }) => removeBackground(input))
  ipcMain.handle('brand:get', () => ({ kit: getBrandKit(), isSet: hasBrandKit() }))
  ipcMain.handle('brand:set', (_e, kit: OrgBrandKit) => saveBrandKit(kit))
  ipcMain.handle('design:generateContent', (_e, input: { prompt: string; designKind: string; audience?: string }) =>
    generateDesignContent(input)
  )
  ipcMain.handle('design:generateVariations', (_e, input: { prompt: string; designKind: string; count?: number; audience?: string }) =>
    generateDesignVariations(input)
  )
  ipcMain.handle('office:exportDocx', (_e, input: { html: string; title: string; page?: PageSetupInput }) => exportDocx(input))
  ipcMain.handle('office:exportPdf', (_e, input: { html: string; title: string; page?: PageSetupInput }) => exportPdf(input))
  ipcMain.handle('office:pickImage', () => pickImage())

  // ── Print… (Write, Cells, Deck, Design, Diagrams) ─────────────────────────
  // The app's own Download ▸ PDF render, sent to the printer through the
  // system dialog (printDocument.ts / printRender.ts). Desktop only: the
  // browser runtime has no printer, so its handler says so and the renderer
  // leaves Print… out there (SPEC §9.5).
  ipcMain.handle('print:document', (_e, input: PrintRequest) => printDocument(input))
  // Cells' Download ▸ PDF, from the same render its print uses.
  ipcMain.handle('print:sheetPdf', (_e, input: SheetPdfRequest) => exportSheetPdf(input))

  // ── Spreadsheet interop + AI fill ─────────────────────────────────────────
  ipcMain.handle('sheet:import', () => importSheet())
  ipcMain.handle('sheet:export', (_e, input: Parameters<typeof exportSheet>[0]) => exportSheet(input))
  ipcMain.handle('sheet:runMacro', (_e, input: { tab: Parameters<typeof runSheetMacro>[0]; code: string }) =>
    runSheetMacro(input.tab, input.code)
  )
  ipcMain.handle('ai:suggestSheetColumns', (_e, input: { prompt: string; existing?: string[] }) => {
    recordAiCall()
    return suggestSheetColumns(input)
  })
  ipcMain.handle(
    'ai:suggestFormula',
    (_e, input: { prompt: string; headers: string[]; activeRef: string; sample?: string[][] }) => {
      recordAiCall()
      return suggestFormula(input)
    }
  )
  ipcMain.handle(
    'ai:fillSheetRange',
    (_e, input: { prompt: string; headers: string[]; rangeRows: number; auto?: boolean }) => {
      recordAiCall()
      return fillSheetRange(input)
    }
  )

  // ── Slides interop + AI ───────────────────────────────────────────────────
  ipcMain.handle('slides:export', (_e, input: Parameters<typeof exportSlides>[0]) => exportSlides(input))
  ipcMain.handle('slides:import', () => importPptx())
  ipcMain.handle('documents:generateSlides', (_e, input: { mode: 'deck' | 'append' | 'redesign'; prompt: string }) => {
    recordAiCall()
    return generateSlideElements(input)
  })

  // ── AI source: PlexiDesk credits vs bring-your-own-key ────────────────────
  // Status snapshot for the settings panel + out-of-credits prompts.
  ipcMain.handle('ai:getStatus', () => getAiStatus())
  // Switch source; invalidate the cached client so the next call honours it.
  ipcMain.handle('ai:setMode', (_e, mode: AiMode) => {
    if (mode !== 'auto' && mode !== 'credits' && mode !== 'byok' && mode !== 'local' && mode !== 'openai') return getAiStatus()
    setAiMode(mode)
    invalidateAnthropicClient()
    // The source decides which embedder runs, and a question vector carries
    // its model tag — a remembered one from the previous embedder would be
    // compared against stored vectors it has nothing to do with.
    clearQueryVectorCache()
    // The AI source decides whether anything routes locally, so local-AI status
    // changed too. Without this the renderer's "Local AI needs a one-time
    // download" notice stayed up after switching to a cloud source, over every
    // editor's toolbar, until the app restarted.
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('localAi:changed', null)
    return getAiStatus()
  })
  // Pull the live balance from the signal server (lazily grants the trial).
  ipcMain.handle('ai:refreshCredits', () => refreshCredits())
  // The renderer confirmed the email (POST /auth/verify-email succeeded): stop
  // treating managed AI as refused, then re-read the balance the trial grant
  // just added.
  ipcMain.handle('ai:markEmailVerified', () => {
    markEmailVerified()
    return refreshCredits()
  })
  // A refusal from the credits proxy (out of credits, model not in plan, email
  // not verified) happens inside some AI call; the prompt explaining it lives in
  // the renderer. Forward each one to every window.
  onCreditEvent((e) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('ai:creditEvent', e)
    }
  })
  // Begin a Stripe checkout for a credit top-up and open it in the browser.
  ipcMain.handle('ai:topUpCredits', async (_e, amountUsd: number) => {
    const result = await startTopUp(amountUsd)
    if (result.ok && result.url) {
      // Server-supplied, so trusted-ish — but a checkout URL is always https and
      // costs nothing to verify, and this is the one call that opens a link the
      // user did not type.
      await openExternalSafe(result.url)
    }
    return result
  })
  // Telemetry snapshot for the renderer to report to the signal server.
  ipcMain.handle('telemetry:collect', () => collectTelemetry())
  // Crash telemetry (WS03): the renderer forwards render-side errors here, and
  // the whole recent crash log is readable back for inspection.
  ipcMain.handle('crash:report', (_e, input: Parameters<typeof recordCrash>[0]) =>
    recordCrash({ ...input, source: 'renderer' })
  )
  ipcMain.handle('crash:list', (_e, limit?: number) => listCrashes(limit))
  // Forwarding: the renderer reads not-yet-sent crashes, POSTs them to the signal
  // server (it holds the session token), then marks them forwarded.
  ipcMain.handle('crash:unforwarded', (_e, limit?: number) => listUnforwarded(limit))
  ipcMain.handle('crash:markForwarded', (_e, ids: string[]) => markForwarded(ids))
  // WS01 sync substrate: the renderer's CRDT engine persists every widget event
  // here (offline queue + local record) and reads back what it hasn't synced.
  ipcMain.handle('crdt:record', (_e, input: ChangeRecordInput) => recordChangeEvent(input))
  ipcMain.handle('crdt:unsynced', (_e, limit?: number) => unsyncedChangeEvents(limit))
  ipcMain.handle('crdt:markSynced', (_e, entries: Array<{ id: string; seq?: number | null }>) =>
    markChangeSynced(entries)
  )
  // Persist onboarding progress locally so it rides the next telemetry snapshot.
  ipcMain.handle(
    'onboarding:record',
    (_e, summary: { coreCompleted: boolean; modulesCompleted: number }) => setOnboardingSummary(summary)
  )
  ipcMain.handle(
    'ai:transformText',
    (_e, input: { text: string; instruction: string; kind?: string }) => {
      recordAiCall()
      return transformText(input)
    }
  )
  ipcMain.handle(
    'ai:suggestWidgetSetup',
    (_e, input: { widgetId: string; prompt?: string }) => {
      recordAiCall()
      return suggestWidgetSetup(input)
    }
  )
  ipcMain.handle(
    'ai:suggestTableRows',
    (_e, tableId: string, prompt: string, count: number) => {
      recordAiCall()
      return suggestTableRows(tableId, prompt, count)
    }
  )

  ipcMain.handle(
    'history:record',
    (_e, url: string, title: string, taskId: string | null, countsAsVisit?: boolean) =>
      recordVisit(url, title, taskId, countsAsVisit ?? true)
  )
  ipcMain.handle('history:recent', (_e, limit: number, taskId?: string | null) =>
    getRecentHistory(limit, taskId ?? null)
  )

  ipcMain.handle('focus:start', (_e, draft: FocusSessionStartDraft) =>
    startFocusSession(draft)
  )
  ipcMain.handle(
    'focus:complete',
    (_e, id: string, patch: FocusSessionCompletePatch) => completeFocusSession(id, patch)
  )
  ipcMain.handle('focus:recent', (_e, limit: number, taskId?: string | null) =>
    listRecentSessions(limit, taskId ?? null)
  )

  // Focus-Mode clusters (split "groups") — per-desk saved split layouts.
  ipcMain.handle('clusters:list', (_e, taskId: string) => listClustersForTask(taskId))
  ipcMain.handle('clusters:save', (_e, draft: FocusClusterDraft) => saveCluster(draft))
  ipcMain.handle('clusters:delete', (_e, id: string) => {
    deleteCluster(id)
  })

  ipcMain.handle('trail:record', (_e, draft: ActivityRecordDraft) => recordActivity(draft))
  ipcMain.handle(
    'trail:recent',
    (_e, taskId: string | null, sinceMs: number, limit: number) =>
      getRecentActivity({ taskId, sinceMs, limit })
  )
  ipcMain.handle(
    'trail:summarize',
    (_e, taskId: string | null, sinceMs: number) => summarizeRecentTrail(taskId, sinceMs)
  )

  ipcMain.handle('model:get', () => getModelMode())
  ipcMain.handle('model:set', (_e, mode: ModelMode) => setModelMode(mode))

  ipcMain.handle(
    'bodyDouble:tick',
    (_e, taskId: string | null, recentMessages: string[]) =>
      generatePresenceNarration(taskId, recentMessages)
  )

  ipcMain.handle('smartStack:propose', (_e, taskId: string) => proposeSmartStacks(taskId))

  ipcMain.handle('connectedApps:list', () => listConnectedApps())
  ipcMain.handle('connectedApps:create', (_e, draft: ConnectedAppDraft) =>
    createConnectedApp(draft)
  )
  ipcMain.handle(
    'connectedApps:update',
    (_e, id: string, patch: ConnectedAppPatch) => updateConnectedApp(id, patch)
  )
  ipcMain.handle('connectedApps:delete', (_e, id: string) => deleteConnectedApp(id))
  ipcMain.handle('connectedApps:reorder', (_e, ids: string[]) =>
    reorderConnectedApps(ids)
  )
  ipcMain.handle('connectedApps:touch', (_e, id: string) => touchConnectedApp(id))
  ipcMain.handle('connectedApps:findByHostname', (_e, hostname: string) =>
    findConnectedAppByHostname(hostname)
  )

  // ── Local app launcher ─────────────────────────────────────────────────────
  // Surfaces native-app management to the renderer. Only the picker can open a
  // file dialog (main-process only); the rest can be called from anywhere.
  ipcMain.handle('localApp:pick', () => pickLocalApp())
  ipcMain.handle('localApp:describe', (_e, appPath: string) =>
    describeLocalApp(appPath)
  )
  ipcMain.handle(
    'localApp:launch',
    (_e, input: { appPath: string | null; bundleId: string | null }) =>
      launchLocalApp(input)
  )
  ipcMain.handle(
    'localApp:isRunning',
    (_e, input: { appPath: string | null; title: string }) =>
      isLocalAppRunning(input)
  )

  // ── Active organisation (multi-org tenancy) ───────────────────────────────
  // The active org is the tenancy boundary for the local workspace. Reading it
  // is what every org-scoped query filters by; setting it (from the org switcher)
  // persists so the choice survives a restart. The renderer reloads its stores
  // after a set so every surface reflects the new org.
  ipcMain.handle('session:getActiveOrg', () => getActiveOrgId())
  ipcMain.handle('session:setActiveOrg', (_e, orgId: string) => setActiveOrgId(orgId))

  // ── Vault (Phase 7) ───────────────────────────────────────────────────────
  ipcMain.handle('vault:meta', () => getVaultMeta())
  ipcMain.handle('vault:isUnlocked', () => isUnlocked())
  ipcMain.handle('vault:create', (_e, master: string) => createVault(master))
  ipcMain.handle('vault:unlock', (_e, master: string) => unlockVault(master))
  ipcMain.handle('vault:lock', () => {
    lockVault()
  })
  ipcMain.handle('vault:listEntries', () => listEntries())
  ipcMain.handle('vault:createEntry', (_e, draft: VaultEntryDraft) =>
    createEntry(draft)
  )
  ipcMain.handle(
    'vault:updateEntry',
    (_e, id: string, patch: VaultEntryPatch) => updateEntry(id, patch)
  )
  ipcMain.handle('vault:deleteEntry', (_e, id: string) => deleteEntry(id))
  ipcMain.handle(
    'vault:changeMasterPassword',
    (_e, currentPassword: string, newPassword: string) =>
      changeMasterPassword(currentPassword, newPassword)
  )
  ipcMain.handle('vault:encrypt', (_e, plaintext: string) => encryptWithMaster(plaintext))
  ipcMain.handle('vault:decrypt', (_e, iv: string, ciphertext: string) =>
    decryptWithMaster(iv, ciphertext)
  )

  // ── Alternative ways to unlock the vault ──────────────────────────────────
  // A registry, not a Touch ID feature: see `main/vaultUnlock.ts`. The renderer
  // asks what is available, enrols one while the vault is open, and later uses
  // it instead of typing the master password. The password always still works.

  ipcMain.handle('vault:unlockMethods', () => listUnlockMethods())

  ipcMain.handle('vault:enrollUnlockMethod', (_e, id: VaultUnlockMethodId) => {
    // Enrolment wraps the LIVE key, so it can only happen while unlocked —
    // there is no path here that derives a key or takes a password.
    const key = getUnlockedKeyCopy()
    if (!key) return { ok: false as const, error: 'Unlock the vault first.' }
    try {
      return enrollUnlockMethod(id, key)
    } finally {
      key.fill(0)
    }
  })

  ipcMain.handle('vault:unlockWithMethod', async (_e, id: VaultUnlockMethodId) => {
    const got = await unlockWithMethod(id, 'unlock your Plexii vault')
    if (!got.ok) return got
    try {
      // The key still faces the verifier. A wrapping from before a password
      // change fails here, and is cleared so the UI offers enrolment again
      // rather than a button that keeps failing.
      const res = unlockWithKey(got.key)
      if (!res.ok) forgetUnlockMethod(id)
      return res
    } finally {
      got.key.fill(0)
    }
  })

  ipcMain.handle('vault:forgetUnlockMethod', (_e, id: VaultUnlockMethodId) => {
    forgetUnlockMethod(id)
    return { ok: true as const }
  })

  // Rotating the master password invalidates every wrapped key. Drop them all,
  // then re-enrol whatever was enrolled — the vault is still open under the new
  // key at this point, so the user is not asked to set Touch ID up again.
  onVaultRekeyed(() => {
    const wasEnrolled = listUnlockMethods()
      .filter((m) => m.enrolled && m.available)
      .map((m) => m.id)
    forgetAllUnlockMethods()
    if (wasEnrolled.length === 0) return
    const key = getUnlockedKeyCopy()
    if (!key) return
    try {
      for (const id of wasEnrolled) enrollUnlockMethod(id, key)
    } finally {
      key.fill(0)
    }
  })

  // ── Energy log ────────────────────────────────────────────────────────────
  ipcMain.handle('energy:log', (_e, level: EnergyLevel) => logEnergy(level))
  ipcMain.handle('energy:current', () => currentEnergy())
  ipcMain.handle('energy:recent', (_e, hours: number) => recentEnergy(hours))

  // ── Calendar time blocks ────────────────────────────────────────────────
  // ── External calendars ────────────────────────────────────────────────────
  // Read-only mirrors of Google / Outlook / ICS calendars. Note what is NOT
  // here: no handler ever returns a token, in any shape. The renderer learns
  // that an account exists and what its email is; the credential stays in the
  // main process, encrypted.
  // Turn a sentence into a metric binding. The schema is assembled HERE rather
  // than trusted from the renderer, so the model can only ever be shown tables
  // that exist and the answer can be checked against them.
  ipcMain.handle('metrics:buildBinding', async (_e, request: string) => {
    try {
      const tables = listTables()
      const schema = tables.map((t) => ({
        id: t.id,
        title: t.title,
        columns: (t.schema?.columns ?? []).map((c) => ({
          id: c.id,
          label: c.label,
          type: String(c.type)
        })),
        rowCount: listRows(t.id).length
      }))
      return await buildMetricBinding(String(request ?? ''), schema)
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })

  // The dashboard wizard's optional last pass. The renderer has already built a
  // working arrangement deterministically and sends it here along with the real
  // widget catalogue for that dashboard; the model may only reorder, resize and
  // drop within that catalogue, and the renderer re-checks everything it says
  // against the catalogue on the way back. With no API key the wizard simply
  // keeps the arrangement it already had.
  ipcMain.handle(
    'dashboardWizard:refine',
    async (
      _e,
      input: {
        surfaceLabel?: string
        answers?: string
        catalogue?: Array<{ id: string; name: string; blurb: string; sizes: string[]; column: 'main' | 'rail' }>
        current?: Array<{ widget: string; size: string }>
      }
    ) => {
      try {
        return await refineDashboardPlan({
          surfaceLabel: String(input?.surfaceLabel ?? 'Dashboard'),
          answers: String(input?.answers ?? ''),
          catalogue: Array.isArray(input?.catalogue) ? input.catalogue : [],
          current: Array.isArray(input?.current) ? input.current : []
        })
      } catch (err) {
        return { ok: false as const, error: (err as Error).message }
      }
    }
  )

  // ── Custom widget inputs ──────────────────────────────────────────────────
  // What a generated widget can see: the widgets wired INTO it, resolved here.
  // There is deliberately no query channel — a widget reads its wires and
  // nothing else, and the user grants that by drawing a line on the canvas.
  ipcMain.handle('customWidget:inputs', (_e, widgetId: string) =>
    resolveWidgetInputs(String(widgetId))
  )
  ipcMain.handle('customWidget:scope', (_e, widgetId: string) =>
    widgetActionScope(String(widgetId))
  )

  // ── Mail folders ──────────────────────────────────────────────────────────
  // Saved criteria for looking at INBOX, optionally about a desk or task.
  // Nothing here touches the mail server: a folder is a view, which is what
  // makes every one of these operations safe and reversible.
  ipcMain.handle('mailTags:list', () => listMailTags())
  ipcMain.handle('mailTags:create', (_e, draft: MailTagDraft) => createMailTag(draft))
  ipcMain.handle('mailTags:update', (_e, id: string, patch: MailTagPatch) =>
    updateMailTag(String(id), patch)
  )
  ipcMain.handle('mailTags:remove', (_e, id: string) => deleteMailTag(String(id)))
  ipcMain.handle('mailTags:pin', (_e, id: string, uid: number) =>
    pinToTag(String(id), Number(uid))
  )
  ipcMain.handle('mailTags:exclude', (_e, id: string, uid: number) =>
    excludeFromTag(String(id), Number(uid))
  )
  ipcMain.handle('mailTags:reorder', (_e, ids: string[]) =>
    reorderMailTags(Array.isArray(ids) ? ids.map(String) : [])
  )

  // ── Contacts ──────────────────────────────────────────────────────────────
  ipcMain.handle('contacts:list', () => listContacts())
  ipcMain.handle('contacts:listForNode', (_e, nodeId: string) => listContactsForNode(nodeId))
  ipcMain.handle('contacts:create', (_e, draft: ContactDraft) => createContact(draft))
  ipcMain.handle('contacts:update', (_e, id: string, patch: ContactPatch) =>
    updateContact(id, patch)
  )
  ipcMain.handle('contacts:remove', (_e, id: string) => deleteContact(id))
  ipcMain.handle('contacts:link', (_e, contactId: string, nodeId: string) =>
    linkContact(contactId, nodeId)
  )
  ipcMain.handle('contacts:unlink', (_e, contactId: string, nodeId: string) =>
    unlinkContact(contactId, nodeId)
  )
  ipcMain.handle('contacts:desks', (_e, contactId: string) => listNodesForContact(contactId))

  // Listing ensures the default internal calendar exists, so a fresh install
  // shows "Plexii" beside the linked ones without a separate setup step.
  ipcMain.handle('extcal:list', () => {
    ensureDefaultInternalCalendar()
    return listExternalCalendars()
  })
  ipcMain.handle('extcal:addInternal', (_e, name: string, color: string | null) =>
    createExternalCalendar({ provider: 'internal', name: name || 'Calendar', sourceRef: '', color, syncMode: 'read' })
  )
  ipcMain.handle('extcal:setDefaultInternal', (_e, id: string) => {
    setDefaultInternalCalendar(id)
    return listExternalCalendars()
  })
  ipcMain.handle('extcal:pushNow', async (_e, id: string) => {
    const cal = getExternalCalendar(id)
    if (!cal) return { ok: false, created: 0, updated: 0, error: 'That calendar is no longer here.' }
    return pushInternalCalendar(cal)
  })
  ipcMain.handle('extcal:listEvents', (_e, fromMs: number, toMs: number) =>
    listExternalEvents(fromMs, toMs)
  )
  ipcMain.handle('extcal:add', async (_e, draft: ExternalCalendarDraft) => {
    if (draft.provider === 'ics') {
      const problem = feedUrlProblem(draft.sourceRef)
      if (problem) return { ok: false as const, error: problem }
    }
    const cal = createExternalCalendar(draft)
    // Sync immediately: an empty calendar that "will fill in later" is
    // indistinguishable from one that is broken.
    const result = await syncCalendar(cal.id)
    return { ok: true as const, calendar: getExternalCalendar(cal.id), result }
  })
  ipcMain.handle('extcal:update', (_e, id: string, patch: Record<string, unknown>) =>
    updateExternalCalendar(id, patch)
  )
  ipcMain.handle('extcal:remove', (_e, id: string) => deleteExternalCalendar(id))
  ipcMain.handle('extcal:sync', (_e, id: string) => syncCalendar(id))

  // OAuth
  // ── Browser extensions ────────────────────────────────────────────────────
  // A folder the person chose, so the picker runs in the main process and the
  // renderer never handles a path it did not get from the user.
  ipcMain.handle('browserExt:list', () => listExtensions())
  ipcMain.handle('browserExt:pick', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Choose an unpacked extension folder',
      message: 'Pick the folder that contains the extension\u2019s manifest.json.',
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false as const, cancelled: true as const }
    return addExtension(res.filePaths[0])
  })
  ipcMain.handle('browserExt:setEnabled', (_e, path: string, enabled: boolean) =>
    setExtensionEnabled(path, enabled)
  )
  ipcMain.handle('browserExt:remove', (_e, path: string) => removeExtension(path))

  ipcMain.handle('extcal:accounts', () => listOAuthAccounts())
  ipcMain.handle('extcal:getProviderConfig', (_e, provider: 'google' | 'microsoft') => ({
    configured: Boolean(getProviderConfig(provider)?.clientId),
    clientId: getProviderConfig(provider)?.clientId ?? '',
    // Whether one is held, never the value: the renderer only needs to know
    // whether to show the field as already filled.
    hasSecret: Boolean(getProviderConfig(provider)?.clientSecret)
  }))
  ipcMain.handle(
    'extcal:setProviderConfig',
    (_e, provider: 'google' | 'microsoft', clientId: string, clientSecret?: string) => {
      setProviderConfig(provider, clientId ? { clientId, clientSecret } : null)
      return { ok: true as const }
    }
  )
  ipcMain.handle('extcal:connect', (_e, provider: 'google' | 'microsoft') => connectOAuth(provider))
  ipcMain.handle('extcal:remoteCalendars', (_e, accountId: string) =>
    listRemoteCalendars(accountId)
  )

  ipcMain.handle('timeblocks:list', (_e, fromMs: number, toMs: number) => {
    // Keep repeating series materialised ahead whenever the calendar is read;
    // idempotent and cheap (each series continues from its newest row).
    materializeRecurringBlocks()
    return listBlocksInRange(fromMs, toMs)
  })
  ipcMain.handle('timeblocks:create', (_e, draft: TimeBlockDraft, origin?: WriteOrigin) =>
    byOrigin(origin, () => createTimeBlock(draft))
  )
  ipcMain.handle('timeblocks:update', (_e, id: string, patch: TimeBlockPatch, origin?: WriteOrigin) =>
    byOrigin(origin, () => updateTimeBlock(id, patch))
  )
  ipcMain.handle('timeblocks:delete', (_e, id: string, scope?: 'one' | 'series', origin?: WriteOrigin) =>
    byOrigin(origin, () => deleteTimeBlock(id, scope ?? 'one'))
  )

  // ── Mac haptics ───────────────────────────────────────────────────────────
  ipcMain.handle('haptics:available', () => isHapticsAvailable())
  ipcMain.handle('haptics:fire', (_e, feel: HapticFeel) => fireHaptic(feel))

  // ── Files (uploads, attachments, previews) ────────────────────────────────
  ipcMain.handle('files:ingestPath', (_e, sourcePath: string) =>
    ingestFromPath(sourcePath)
  )
  // Recursively import a whole local folder into the Drive under `parentId`, so it
  // becomes part of the workspace + brain. Shows a directory picker.
  ipcMain.handle('fileManager:importFolder', async (_e, parentId: string | null) => {
    const parent = BrowserWindow.getFocusedWindow()
    const opts = { title: 'Import a folder into your Drive', properties: ['openDirectory' as const] }
    const open = parent ? await dialog.showOpenDialog(parent, opts) : await dialog.showOpenDialog(opts)
    if (open.canceled || open.filePaths.length === 0) return { ok: false as const, canceled: true as const }
    const res = importFolderTree(open.filePaths[0], parentId ?? null)
    return { ok: true as const, ...res }
  })
  ipcMain.handle(
    'files:ingestBuffer',
    (
      _e,
      input: { buffer: ArrayBuffer; originalName: string; mimeType: string; parentId?: string | null }
    ) =>
      ingestFromBuffer({
        buffer: new Uint8Array(input.buffer),
        originalName: input.originalName,
        mimeType: input.mimeType,
        parentId: input.parentId ?? null
      })
  )
  ipcMain.handle('files:get', (_e, id: string) => getFile(id))
  // Store a linked image in the Drive so the desk owns it, rather than
  // depending on a host and often a login that is not ours.
  ipcMain.handle('files:ingestUrl', (_e, url: string, parentId?: string | null) =>
    ingestImageFromUrl(String(url || ''), { parentId: parentId ?? null })
  )
  ipcMain.handle('files:delete', (_e, id: string) => deleteFile(id))

  // Document export — the markdown widget (and any rich-text surface) hands us
  // a fully self-contained, styled HTML string. We save it as a standalone
  // .html file, or render it in a hidden window and printToPDF for a clean PDF,
  // writing either through the native save dialog so the user picks the spot.
  // ── Workspace backup / export / restore ─────────────────────────────────
  // A backup is one consistent SQLite snapshot. Export writes it where the user
  // chooses; restore validates a chosen file, snapshots current data for safety,
  // swaps it in, and reports back so the renderer can reload onto the new data.
  ipcMain.handle('backup:info', () => backupInfo())
  // Before "Keep this device local" is turned off (lib/localOnlyMode): keep a
  // copy of this device's workspace, since resumed sync lets the server's
  // version win where both sides changed an item.
  ipcMain.handle('backup:snapshotBeforeSyncResume', async () => {
    try {
      return { ok: true as const, path: await snapshotBeforeSyncResume() }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })
  ipcMain.handle('backup:export', async () => {
    const parent = BrowserWindow.getFocusedWindow()
    const opts = {
      title: 'Export a PlexiiDesk backup',
      defaultPath: defaultExportName(),
      filters: [{ name: 'PlexiiDesk backup', extensions: ['fbbackup'] }]
    }
    const { canceled, filePath } = parent
      ? await dialog.showSaveDialog(parent, opts)
      : await dialog.showSaveDialog(opts)
    if (canceled || !filePath) return { ok: false as const, canceled: true as const }
    try {
      await createBackup(filePath)
      return { ok: true as const, path: filePath }
    } catch (e) {
      return { ok: false as const, error: (e as Error).message }
    }
  })
  // Portable export: one readable JSON of authored content, versioned and honest
  // about what it omits. A .fbbackup answers "restore yesterday"; this answers
  // "let me leave with my work", which is a different promise and needs a
  // different file.
  // One desk, packed for a 48-hour share. Built here because it reads the
  // database and the file bytes; the renderer posts it to Signal, which is
  // where the account token lives.
  // `presentation` (optional) is how the link presents the desk: the view it
  // opens in, the sender's arrangements and what each website shows -- see
  // shared/sitePresentation.ts. Websites are resolved here, in the main
  // process, because deciding them means visiting them (sitePreview.ts).
  ipcMain.handle('shares:buildDeskBundle', async (_e, deskId: string, presentation?: SharePresentationRequest) => {
    try {
      const id = String(deskId || '')
      const resolved = presentation ? await resolvePresentation(id, presentation) : null
      // Anyone holding a link to use can fetch what it carries without signing
      // in, so it is packed as a live link's is: private work widgets (an
      // agent's instructions, a webhook's secret, somebody's mail) stay on this
      // computer as notes in their place, and the sheet says which (4.3.47).
      const privateKept: PrivateWidgetKept[] = []
      const bundle = await buildDeskBundle(id, {
        audience: 'public',
        privateKept,
        ...(resolved ? { presentation: resolved.input } : {})
      })
      // A picture that was taken but did not fit went out as a link card; say so
      // beside the sites that could not be pictured at all.
      const sitesOmitted = [...(resolved?.notes ?? [])]
      for (const [wid, site] of Object.entries(resolved?.input.sites ?? {})) {
        if (site.show === 'picture' && site.picture && bundle.presentation?.sites?.[wid]?.show !== 'picture') {
          let host = site.url
          try {
            host = new URL(site.url).hostname.replace(/^www\./, '')
          } catch {
            /* keep the address */
          }
          sitesOmitted.push({ widgetId: wid, host, why: PICTURE_OMITTED_FOR_SIZE })
        }
      }
      return {
        ok: true as const,
        json: JSON.stringify(bundle),
        title: bundle.desk.title,
        counts: bundle.counts,
        filesOmitted: bundle.filesOmitted,
        sitesOmitted,
        privateKept
      }
    } catch (e) {
      return { ok: false as const, error: (e as Error).message }
    }
  })

  // One website on a desk, visited in a clean signed-out window (or recalled
  // from the last visit) so the share sheet can show what a link will show.
  ipcMain.handle('sitePreview:prepare', async (_e, widgetId: string, embedderOrigin: string, force?: boolean) =>
    prepareSitePreview(String(widgetId ?? ''), String(embedderOrigin ?? ''), force === true)
  )
  // The websites on a desk and every desk filed under it: what a link carries.
  ipcMain.handle('sitePreview:list', async (_e, deskId: string) => listDeskSites(String(deskId ?? '')))

  // A bundle that arrived as data. The desktop reaches this when a recipient
  // opens a desk file they were given; the browser reaches it from a share link.
  ipcMain.handle('shares:importBundle', async (_e, bundle: unknown) =>
    importDeskBundle(bundle as never)
  )

  ipcMain.handle('workspace:exportJson', async () => {
    const parent = BrowserWindow.getFocusedWindow()
    const opts = {
      title: 'Export your workspace',
      defaultPath: defaultWorkspaceExportName(),
      filters: [{ name: 'Plexii workspace export', extensions: ['json'] }]
    }
    const { canceled, filePath } = parent
      ? await dialog.showSaveDialog(parent, opts)
      : await dialog.showSaveDialog(opts)
    if (canceled || !filePath) return { ok: false as const, canceled: true as const }
    try {
      const r = exportWorkspaceJson(filePath)
      return { ok: true as const, path: r.path, bytes: r.bytes, counts: r.counts }
    } catch (e) {
      return { ok: false as const, error: (e as Error).message }
    }
  })
  ipcMain.handle('workspace:importJson', async () => {
    const parent = BrowserWindow.getFocusedWindow()
    const openOpts = {
      title: 'Import a workspace export',
      properties: ['openFile' as const],
      filters: [{ name: 'Plexii workspace export', extensions: ['json'] }]
    }
    const open = parent
      ? await dialog.showOpenDialog(parent, openOpts)
      : await dialog.showOpenDialog(openOpts)
    if (open.canceled || !open.filePaths[0]) return { ok: false as const, canceled: true as const }
    try {
      return importWorkspaceJson(open.filePaths[0])
    } catch (e) {
      return { ok: false as const, imported: 0, skipped: 0, byTable: {}, reason: (e as Error).message }
    }
  })
  ipcMain.handle('backup:restore', async () => {
    const parent = BrowserWindow.getFocusedWindow()
    const open = parent
      ? await dialog.showOpenDialog(parent, {
          title: 'Restore from a PlexiiDesk backup',
          properties: ['openFile'],
          filters: [{ name: 'PlexiiDesk backup', extensions: ['fbbackup', 'db'] }]
        })
      : await dialog.showOpenDialog({
          title: 'Restore from a PlexiiDesk backup',
          properties: ['openFile'],
          filters: [{ name: 'PlexiiDesk backup', extensions: ['fbbackup', 'db'] }]
        })
    if (open.canceled || open.filePaths.length === 0) {
      return { ok: false as const, canceled: true as const }
    }
    const src = open.filePaths[0]
    const valid = validateBackupFile(src)
    if (!valid.ok) return { ok: false as const, error: valid.error }

    // Destructive: replacing all current data. Confirm explicitly first.
    const confirmOpts = {
      type: 'warning' as const,
      buttons: ['Cancel', 'Replace my data'],
      defaultId: 0,
      cancelId: 0,
      title: 'Restore from backup',
      message: 'Replace all your current data with this backup?',
      detail:
        'Your current data will be snapshotted first (you can recover it from the backups folder), then replaced. PlexiiDesk will reload when done.'
    }
    const { response } = parent
      ? await dialog.showMessageBox(parent, confirmOpts)
      : await dialog.showMessageBox(confirmOpts)
    if (response !== 1) return { ok: false as const, canceled: true as const }

    const result = await restoreFromFile(src)
    if (!result.ok) return { ok: false as const, error: result.error }
    return { ok: true as const, safetyBackupPath: result.safetyBackupPath }
  })
  ipcMain.handle('backup:revealFolder', () => {
    electronShell.openPath(backupInfo().dir)
    return { ok: true as const }
  })

  ipcMain.handle(
    'export:html',
    async (_e, input: { html: string; suggestedName: string }) => {
      const name = input.suggestedName.replace(/\.html?$/i, '') || 'note'
      const parent = BrowserWindow.getFocusedWindow()
      const opts = { defaultPath: `${name}.html`, filters: [{ name: 'HTML', extensions: ['html'] }] }
      const { canceled, filePath } = parent
        ? await dialog.showSaveDialog(parent, opts)
        : await dialog.showSaveDialog(opts)
      if (canceled || !filePath) return { ok: false as const }
      await writeFile(filePath, input.html, 'utf8')
      return { ok: true as const, path: filePath }
    }
  )
  ipcMain.handle(
    'export:pdf',
    async (_e, input: { html: string; suggestedName: string }) => {
      const name = input.suggestedName.replace(/\.pdf$/i, '') || 'note'
      const parent = BrowserWindow.getFocusedWindow()
      const opts = { defaultPath: `${name}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] }
      const { canceled, filePath } = parent
        ? await dialog.showSaveDialog(parent, opts)
        : await dialog.showSaveDialog(opts)
      if (canceled || !filePath) return { ok: false as const }
      const render = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
      try {
        await render.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(input.html))
        const pdf = await render.webContents.printToPDF({
          printBackground: true,
          pageSize: 'A4',
          // Electron 44 dropped `marginType`. 'default' meant "let Chromium
          // choose", which is now what OMITTING margins does — so the option
          // goes rather than being translated into numbers that would freeze
          // today's default in place.
        })
        await writeFile(filePath, pdf)
      } finally {
        render.destroy()
      }
      return { ok: true as const, path: filePath }
    }
  )
  // Extract readable plain text from a file (PDF/Word/spreadsheet/text). Used by
  // wires + desk agents + the brain to read file CONTENTS; also lets the UI show
  // "what's in this file". Returns null for a binary with no text.
  ipcMain.handle('files:extractText', (_e, id: string) => extractFileText(id))
  // Sync the whole workspace (desks, documents, notes/pages, Drive files) into the
  // PlexiBrain knowledge base. Idempotent; returns honest counts.
  ipcMain.handle('brain:ingestWorkspace', () => ingestWorkspaceIntoBrain())
  ipcMain.handle('files:read', async (_e, id: string) => {
    const r = await readFileBytes(id)
    if (!r) return null
    // Buffer → ArrayBuffer for the IPC bridge so the renderer can wrap in a Blob.
    return {
      mimeType: r.mimeType,
      buffer: r.bytes.buffer.slice(
        r.bytes.byteOffset,
        r.bytes.byteOffset + r.bytes.byteLength
      )
    }
  })
  // An Excel workbook in Files as its first sheet's snippet body, for a drop
  // into an office app (renderer/src/lib/filesDragForms.ts). Only an id comes
  // in: the row, its type, the size cap and the package are all checked here
  // (main/sheetXlsxRead.ts), and a refusal says why.
  ipcMain.handle('files:readSheet', (_e, id: string) => readXlsxSheetForDrop(id))
  // pickAndIngest: opens the native file picker AND copies the chosen file
  // into userData/files in one round-trip. Returns the new FbFile or null
  // if the user cancelled.
  ipcMain.handle(
    'files:pickAndIngest',
    (_e, opts?: { title?: string; defaultPath?: string }) =>
      pickAndIngestFile(opts ?? {})
  )
  // QuickLook-backed thumbnail for any ingested file. Cached on disk by file
  // id + size, regenerated only on cache miss.
  ipcMain.handle(
    'files:thumbnail',
    (_e, id: string, opts?: { size?: number }) =>
      thumbnailForFile(id, opts ?? {})
  )
  // Open a locally ingested file in the user's default app (Preview, Word,
  // VS Code, etc. — whatever Finder would open). Returns { ok } discriminated
  // result so the renderer can surface error toasts.
  ipcMain.handle('files:open', (_e, id: string) => openLocalFile(id))
  // Open a remote URL in the user's default browser. Allowed only for
  // http: / https: — other protocols return { ok: false, error }.
  ipcMain.handle('files:openExternal', (_e, url: string) => openExternalUrl(url))

  // ── File / folder manager ─────────────────────────────────────────────────
  // fb_files doubles as a foldered library: folders, imported external files,
  // and references to internal documents. Handlers are thin wrappers over the
  // db/files manager functions plus OS-level pick/reveal in filePreviews.
  ipcMain.handle('fileManager:list', (_e, parentId: string | null) => listFileEntries(parentId))
  ipcMain.handle('fileManager:get', (_e, id: string) => getFileEntry(id))
  ipcMain.handle('fileManager:path', (_e, id: string | null) => fileFolderPath(id))
  ipcMain.handle(
    'fileManager:createFolder',
    (_e, parentId: string | null, name: string, explicitId?: string, origin?: WriteOrigin) =>
      byOrigin(origin, () => createFileFolder(parentId, name, explicitId))
  )
  ipcMain.handle('fileManager:rename', (_e, id: string, name: string, origin?: WriteOrigin) =>
    byOrigin(origin, () => renameFileEntry(id, name))
  )
  ipcMain.handle('fileManager:move', (_e, id: string, newParentId: string | null, origin?: WriteOrigin) =>
    byOrigin(origin, () => moveFileEntry(id, newParentId))
  )
  ipcMain.handle('fileManager:moveToOrg', (_e, id: string, orgId: string, teamId?: string | null) =>
    moveFileToOrg(String(id || ''), String(orgId || ''), teamId ?? null)
  )
  ipcMain.handle('fileManager:delete', (_e, id: string, origin?: WriteOrigin) => byOrigin(origin, () => deleteFileEntry(id)))
  ipcMain.handle('fileManager:restore', (_e, ids: string[]) => restoreFileEntries(ids))
  ipcMain.handle('fileManager:listTrashed', () => listTrashedFileEntries())
  ipcMain.handle('fileManager:restoreDeep', (_e, id: string) => restoreFileEntryDeep(id))
  ipcMain.handle('fileManager:purge', (_e, id: string) => purgeFileEntry(id))
  ipcMain.handle('fileManager:search', (_e, query: string) => searchFileEntries(query))
  ipcMain.handle('fileManager:addTags', (_e, fileId: string, tags: string[], source?: 'user' | 'ai') =>
    addFileTags(fileId, tags, source)
  )
  ipcMain.handle('fileManager:removeTag', (_e, fileId: string, tag: string) => removeFileTag(fileId, tag))
  ipcMain.handle('fileManager:allTags', () => allFileTags())
  ipcMain.handle('fileManager:entriesByTag', (_e, tag: string) => fileEntriesByTag(tag))
  ipcMain.handle('fileManager:untaggedEntries', () => untaggedFileEntries())
  ipcMain.handle('fileManager:listSmartFolders', () => listFileSmartFolders())
  ipcMain.handle('fileManager:createSmartFolder', (_e, name: string, tags: string[], search?: string) =>
    createFileSmartFolder(name, tags, search)
  )
  ipcMain.handle('fileManager:deleteSmartFolder', (_e, id: string) => deleteFileSmartFolder(id))
  ipcMain.handle('fileManager:smartFolderEntries', (_e, tags: string[], search?: string) =>
    fileSmartFolderEntries(tags, search)
  )
  // Auto-filing: read the item's text + the existing tag vocabulary and let the
  // AI propose tags. Suggest-only; the renderer decides what to accept.
  ipcMain.handle('files:suggestTags', async (_e, fileId: string) => {
    const entry = getFileEntry(fileId)
    if (!entry) return { ok: false, error: 'Item not found' }
    let content = ''
    if (entry.kind === 'doc' && entry.docId) {
      const doc = getDocument(entry.docId)
      if (doc) content = `${doc.title}\n${extractDocText(doc.docType, doc.body)}`
    } else {
      // A binary file: only its name and type are readable for now.
      content = `File name: ${entry.name}${entry.ext ? ` (${entry.ext})` : ''}`
    }
    const existingTags = allFileTags().map((t) => t.tag)
    recordAiCall()
    return suggestFileTags(content, existingTags)
  })
  // Topic grouping for the Columns view: label each desk object with a short topic
  // so the view can lay them out as topical columns. Suggest-only; honest
  // degradation (needsApiKey) when no AI is configured.
  ipcMain.handle(
    'ai:groupByTopic',
    async (_e, items: Array<{ id: string; title: string; text: string }>) => {
      recordAiCall()
      return groupWidgetsByTopic(items)
    }
  )
  // Ask-your-workspace: retrieve the most relevant documents for the question,
  // then answer grounded in them with citations. Returns the answer plus the
  // source documents (with snippet + whether each was cited) for the UI.
  ipcMain.handle(
    'workspace:ask',
    async (_e, question: string, history?: Array<{ question: string; answer: string }>) => {
      // Answer the empty case before doing any work. Without this a missing or
      // blank question still ran retrieval and a local embedding pass, so the
      // renderer's promise sat unsettled for seconds with nothing to settle it.
      if (typeof question !== 'string' || question.trim() === '') {
        return { ok: false as const, error: 'Ask a question first.', sources: [], proposals: [] as ActionProposal[] }
      }
      const hist = Array.isArray(history) ? history.slice(-4) : []
      // Retrieve using the recent thread so a bare follow-up ("what about year two?")
      // still pulls the documents the conversation is actually about.
      const query = [...hist.map((h) => h.question), question].join(' ')
      const sources = await retrieveSources(query)
      const buildSourceMeta = (citedIds: Set<string>): Array<{ docId: string; title: string; docType: string; snippet: string; cited: boolean }> =>
        sources.map((s) => ({ docId: s.docId, title: s.title, docType: s.docType, snippet: s.snippet, cited: citedIds.has(s.docId) }))
      // Semantic answer cache: a near-identical question, with the workspace
      // unchanged since (version-stamped, so any doc edit invalidates it), reuses
      // the prior answer for free — no model call. The embedding is local unless
      // Background AI tasks is on (backgroundAiGate.ts).
      const qvec = (await gatedEmbedQueryTagged(query))?.vector ?? null
      if (qvec) {
        const hit = lookupAnswer(qvec, Date.now())
        if (hit) {
          return {
            ok: true,
            answer: hit.answer,
            citedDocIds: hit.citedDocIds,
            cached: true,
            sources: buildSourceMeta(new Set(hit.citedDocIds)),
            proposals: [] as ActionProposal[]
          }
        }
      }
      if (sources.length) recordAiCall()
      const res = await askWorkspace(
        question,
        sources.map((s) => ({
          docId: s.docId,
          title: s.title,
          docType: s.docType,
          text: s.text,
          summary: s.summary,
          category: s.category,
          dates: s.dates,
          entities: s.entities
        })),
        hist
      )
      // Cache a successful answer for the current workspace version.
      // An answer the grounding check marked is not cached: a repeat would lose
      // its "check this" marks, and it should be asked afresh anyway.
      if (res.ok && res.answer && qvec && !res.grounding) storeAnswer(qvec, res.answer, res.citedDocIds ?? [], Date.now())
      const cited = new Set(res.citedDocIds ?? [])
      const sourceMeta = buildSourceMeta(cited)
      // "Offer to create anything": once the answer is in, let the brain propose
      // concrete things it could build from it. Approval happens in the renderer;
      // a failure here never blocks the answer.
      let proposals: ActionProposal[] = []
      if (res.ok && res.answer) {
        const suggestion = await suggestWorkspaceActions(
          question,
          res.answer,
          sources.map((s) => ({ title: s.title, docType: s.docType })),
          Date.now()
        ).catch(() => ({ ok: false as const }))
        if (suggestion.ok && 'proposals' in suggestion && suggestion.proposals) proposals = suggestion.proposals
      }
      return { ...res, sources: sourceMeta, proposals }
    }
  )
  // Streaming ask-your-workspace: same retrieval + grounding, but the answer
  // streams to the renderer over a per-request channel so it appears live.
  ipcMain.handle(
    'workspace:askStream',
    async (
      e,
      question: string,
      history: Array<{ question: string; answer: string }> | undefined,
      requestId: string,
      docContext?: { title?: string; text?: string } | null
    ) => {
      const hist = Array.isArray(history) ? history.slice(-4) : []
      // Scope: when the caller passes the open document's text, ground ONLY on it
      // (the "This document" scope); otherwise retrieve across the whole workspace.
      // A long document is cut to its opening plus the passages that answer
      // the question, not to its first 12,000 characters (passageRetrieval.ts).
      const sources =
        docContext && docContext.text && docContext.text.trim()
          ? [{ docId: 'current-doc', title: docContext.title || 'This document', docType: 'doc', snippet: docContext.text.slice(0, 200), text: await documentScopeText(question, docContext.text), score: 1 }]
          : await retrieveSources([...hist.map((h) => h.question), question].join(' '))
      if (sources.length) recordAiCall()
      const channel = `workspace:askStream:${requestId}`
      const res = await askWorkspaceStream(
        question,
        sources.map((s) => ({
          docId: s.docId,
          title: s.title,
          docType: s.docType,
          text: s.text,
          summary: s.summary,
          category: s.category,
          dates: s.dates,
          entities: s.entities
        })),
        hist,
        (delta) => e.sender.send(channel, { type: 'delta', payload: delta })
      )
      const cited = new Set(res.citedDocIds ?? [])
      const sourceMeta = sources.map((s) => ({
        docId: s.docId,
        title: s.title,
        docType: s.docType,
        snippet: s.snippet,
        cited: cited.has(s.docId)
      }))
      // "Offer to create anything": once the answer is in, let the brain propose
      // concrete things it could build from it. Approval happens in the renderer;
      // a failure here never blocks the answer.
      let proposals: ActionProposal[] = []
      if (res.ok && res.answer) {
        const suggestion = await suggestWorkspaceActions(
          question,
          res.answer,
          sources.map((s) => ({ title: s.title, docType: s.docType })),
          Date.now()
        ).catch(() => ({ ok: false as const }))
        if (suggestion.ok && 'proposals' in suggestion && suggestion.proposals) proposals = suggestion.proposals
      }
      return { ...res, sources: sourceMeta, proposals }
    }
  )
  // The documents most related to a given one, by content overlap. No AI.
  ipcMain.handle('workspace:related', async (_e, docId: string) => {
    return relatedDocuments(docId, 5).map((s) => ({
      docId: s.docId,
      title: s.title,
      docType: s.docType,
      snippet: s.snippet
    }))
  })
  ipcMain.handle('fileManager:fileDocument', (_e, docId: string, parentId: string | null) =>
    fileDocument(docId, parentId)
  )
  ipcMain.handle('fileManager:unfiledDocuments', () => unfiledDocuments())
  ipcMain.handle('fileManager:locateDocument', (_e, docId: string) => locateDocument(docId))
  ipcMain.handle('fileManager:pickFiles', (_e, parentId: string | null) => pickFilesIntoFolder(parentId))
  ipcMain.handle('fileManager:reveal', (_e, id: string) => revealFile(id))

  // ── Voice / video note AI pipeline ────────────────────────────────────────
  // Three independently-invokable stages so the renderer can:
  //   1. Record → transcribe (calls Whisper)
  //   2. Choose Full / Cleaned / Summary → render the chosen text
  //   3. (optional) Run action extraction → preview proposals → apply
  // Each returns a tagged-union result so the renderer can branch on
  // result.ok without unwrapping exceptions.
  ipcMain.handle(
    'ai:transcribeAudio',
    (
      _e,
      input: {
        buffer?: ArrayBuffer
        mimeType?: string
        samples?: ArrayBuffer | Float32Array
        sampleRate?: number
        forceProvider?: 'cloud' | 'local'
      }
    ) => {
      // Float32Array travels via structured-clone over IPC and tends to
      // arrive intact, but defensively normalise from ArrayBuffer as
      // well (in case a serializer flattens the typed-array tag).
      let samples: Float32Array | undefined
      if (input.samples instanceof Float32Array) {
        samples = input.samples
      } else if (input.samples instanceof ArrayBuffer) {
        samples = new Float32Array(input.samples)
      }
      return transcribeAudio({
        bytes: input.buffer ? new Uint8Array(input.buffer) : undefined,
        mimeType: input.mimeType,
        samples,
        sampleRate: input.sampleRate,
        // M6 live round caught this seam dropping forceProvider on the
        // floor: the renderer forced 'local' (CR-11), this handler didn't
        // pass it, and the cloud PREFERENCE answered instead — failing
        // closed only because meeting callers send samples without bytes.
        forceProvider:
          input.forceProvider === 'local' || input.forceProvider === 'cloud'
            ? input.forceProvider
            : undefined
      })
    }
  )
  ipcMain.handle(
    'ai:processTranscript',
    (_e, input: { transcript: string; mode: ProcessMode }) =>
      processTranscript(input.transcript, input.mode)
  )
  ipcMain.handle(
    'ai:extractActionsFromTranscript',
    (_e, input: { transcript: string }) =>
      extractActionsFromTranscript(input.transcript)
  )
  ipcMain.handle(
    'ai:processMeetingEnd',
    (_e, input: { transcript: string; meetingTitle?: string; durationSec?: number | null }) =>
      processMeetingEnd(input)
  )

  // Transcription provider preference — read + write the persisted
  // choice between 'cloud' (OpenAI Whisper) and 'local' (Transformers.js).
  // Flipping to 'local' immediately fires a preload so the user doesn't
  // wait ~30s on their first recording.
  // ── Mind-mapper AI pipeline ───────────────────────────────────────────────
  // Three handlers backing the mind-map widget:
  //   - mindmap:expand        — Claude generates 3-5 child branches
  //   - mindmap:listAgents    — read .claude/agents/*.md
  //   - mindmap:suggestAgents — Claude picks 1-3 best matches per node
  ipcMain.handle(
    'mindmap:expand',
    (
      _e,
      input: {
        rootPath: string[]
        nodeLabel: string
        nodeKind?: MindMapNodeKind
        guidance?: string
      }
    ) => expandMindMapNode(input)
  )

  // workspaceResolver handles the path probing in one centralised
  // place (settings override → cwd walk → known operator paths →
  // userData fallback). Returns the inventory PLUS metadata so the
  // renderer can show "Agents from: <path>" and offer Open-in-Finder.
  ipcMain.handle('mindmap:listAgents', () => listAvailableAgents())

  // Open-in-Finder for the workspace the resolver found. Exposed under the
  // `agents:` namespace because the resolver primarily serves the agent system.
  ipcMain.handle('agents:revealInFinder', (_e, path: string) => {
    try {
      electronShell.showItemInFolder(path)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  ipcMain.handle(
    'mindmap:suggestAgents',
    (
      _e,
      input: {
        rootPath: string[]
        nodeLabel: string
        nodeKind?: MindMapNodeKind
        candidates: LocalAgent[]
      }
    ) => suggestAgentsForNode(input)
  )

  // Phase 2A — Agent creation. Generates the body via Claude Sonnet
  // and writes a new .md file to <workspace>/.claude/agents/.
  ipcMain.handle(
    'agents:create',
    (
      _e,
      input: {
        slug: string
        description: string
        model: AgentModelTier
        tools: AgentTool[]
        purpose: string
        contextPath?: string[]
      }
    ) => createAgent(input)
  )

  // Phase 2C foundation — single-turn agent invocation. Returns
  // ActionProposal[] for the renderer to review-and-apply via the
  // existing chat-side flow. NOT autonomous; user is always in the
  // loop. See agentDispatcher.ts for the PHASE_3 markers.
  ipcMain.handle(
    'agents:invoke',
    (
      _e,
      input: {
        agentPath: string
        rootPath: string[]
        nodeLabel: string
        nodeKind: string
        userMessage: string
        conversationHistory?: Array<{ role: 'user' | 'agent'; content: string }>
        conversationKey?: string
        nodeId?: string | null
      }
    ) => invokeAgent(input)
  )

  // Phase 2 polish — outcome recording + per-agent stats + undo.
  ipcMain.handle(
    'agents:recordOutcome',
    (
      _e,
      input: {
        invocationId: string
        agentSlug: string
        proposalId: string
        proposalKind: string
        action: 'applied' | 'dismissed' | 'undone'
        createdEntityRef?: string | null
      }
    ) => {
      recordOutcome(input)
      return { ok: true }
    }
  )
  ipcMain.handle(
    'agents:statsForSlug',
    (_e, slug: string) => statsForSlug(slug)
  )
  ipcMain.handle('agents:undoLast', () => undoLastApply())

  ipcMain.handle('voice:getProvider', () => getTranscriptionProvider())
  // M2 — warm the on-device model WITHOUT flipping the provider preference:
  // meetings always transcribe locally (CR-11), so the download/load cost is
  // paid while the meeting runs, not after it ends.
  ipcMain.handle('voice:preloadLocal', () => preloadLocalWhisper())
  // M4 — live transcript chunks: serial queue, oldest shed under backlog.
  ipcMain.handle('voice:transcribeLive', (_e, pcm: ArrayBuffer | Float32Array) => {
    const samples = pcm instanceof Float32Array ? pcm : new Float32Array(pcm)
    return enqueueLiveChunk(samples)
  })
  ipcMain.handle('voice:getProviderState', () => transcriptionProviderState())
  // Returns the engine really in force with the result: while the AI source is
  // Local, transcription stays on this device whatever was picked here, and the
  // renderer must say so instead of reporting a switch to cloud.
  ipcMain.handle('voice:setProvider', async (_e, p: TranscriptionProvider) => {
    setTranscriptionProvider(p)
    if (p === 'local') {
      const result = await preloadLocalWhisper()
      return { ok: result.ok, error: result.error, ...transcriptionProviderState() }
    }
    return { ok: true, ...transcriptionProviderState() }
  })

  // Voice prefs (the mascot hold + dictation UX). The voiceCommand
  // proposals ENGINE is retired (A6/B0, R30) — its sanitiser discipline
  // lives on in ai/browserAgentEnvelope.ts.
  ipcMain.handle('voiceCommand:getPrefs', () => getVoiceCommandPrefs())
  ipcMain.handle(
    'voiceCommand:setPrefs',
    (_e, patch: Parameters<typeof setVoiceCommandPrefs>[0]) =>
      setVoiceCommandPrefs(patch)
  )
  // Agentic browsing (A6/B1) — the deterministic action bridge. Every page
  // action funnels through performAgentAction's single door inside main (the
  // B2 loop in ai/browserAgent.ts); the renderer holds only the kill switch,
  // which flips the run's abort flag so every later action refuses.
  ipcMain.handle('agentBrowser:stopRun', (_e, runId: string) => stopAgentRun(runId))
  // The agentic-browsing loop (A6/B2): start returns the runId immediately;
  // progress arrives as browserAgent:event pushes. consent answers the R26
  // pause; the grant list is reviewable and revocable (settings, B3/B4).
  ipcMain.handle(
    'browserAgent:start',
    (_e, input: { wcId: number; task: string; startUrl?: string }) => runBrowserAgent(input)
  )
  ipcMain.handle('browserAgent:stop', (_e, runId: string) => stopBrowserAgent(runId))
  // Steer a run without restarting it. Queued on the run and shown to the model
  // at the top of its next round — Stop-and-start-again was the only way to
  // redirect one, and that threw away everything it had found.
  ipcMain.handle('browserAgent:steer', (_e, runId: string, text: string) => steerAgentRun(runId, text))
  ipcMain.handle(
    'browserAgent:consent',
    (_e, runId: string, granted: boolean, remember: boolean) =>
      resolveBrowserConsent(runId, granted, remember)
  )
  // Put a finished run's findings to work. The renderer hands back the run's
  // task and findings; main plans the destination and returns ordinary action
  // proposals for the user to review.
  ipcMain.handle(
    'browserAgent:deliver',
    (_e, input: { task: string; findings: unknown; taskId: string | null }) =>
      planFindingsDelivery({
        task: String(input?.task ?? ''),
        findings: normalizeFindings(input?.findings),
        taskId: input?.taskId ?? null
      })
  )
  ipcMain.handle('browserConsent:list', () => listConsent())
  ipcMain.handle('browserConsent:revoke', (_e, host: string) => revokeConsent(host))
  // File import — system file picker, plus a content-aware converter
  // that turns .txt/.md/.csv/.json into widget drafts.
  ipcMain.handle('fileImport:pick', () => pickFileForImport())
  ipcMain.handle(
    'fileImport:run',
    (_e, args: { path: string; preferredTextKind?: ImportTargetKind }) =>
      importFile(args.path, args.preferredTextKind ?? 'page')
  )
  // Table import wizard — pick a tabular file and read it into a normalised
  // { headers, rows } grid the renderer maps onto an existing table.
  ipcMain.handle('fileImport:pickGrid', () => pickGridFileForImport())
  ipcMain.handle('fileImport:parseGrid', async (_e, path: string) => {
    const { parseGridFromFile } = await import('../gridImport')
    return parseGridFromFile(path)
  })

  // ── Tables (Notion/Airtable-style databases) ──────────────────────────────
  ipcMain.handle('tables:list', () => listTables())
  ipcMain.handle('tables:get', (_e, id: string) => getTable(id))
  ipcMain.handle('tables:create', (_e, draft: FbTableDraft, origin?: WriteOrigin) => byOrigin(origin, () => createTable(draft)))
  ipcMain.handle('tables:update', (_e, id: string, patch: FbTablePatch, origin?: WriteOrigin) => {
    // A rename has to reach the desk too. The table's name lives on the table
    // record, but every desk-level surface reads the widget, so renaming a
    // table left "Untitled table" showing in summaries and Gallery.
    const before = typeof patch.title === 'string' ? getTable(id) : null
    const updated = byOrigin(origin, () => {
      const u = updateTable(id, patch)
      if (u && before && typeof patch.title === 'string' && patch.title !== before.title) {
        syncTableWidgetTitles(id, before.title, patch.title)
      }
      return u
    })
    onTableChanged(id)
    return updated
  })
  ipcMain.handle('tables:delete', (_e, id: string, origin?: WriteOrigin) => byOrigin(origin, () => deleteTable(id)))
  ipcMain.handle('tables:listRows', (_e, tableId: string) => listRows(tableId))
  // A table FILE's text is its rows (docs/widget-files.md): every row write
  // tells the widget-file store, which re-indexes it and, while it still has a
  // placeholder name, names it from its header and row count.
  ipcMain.handle('tables:createRow', (_e, draft: FbRowDraft, origin?: WriteOrigin) => {
    const row = byOrigin(origin, () => createRow(draft))
    onTableChanged(draft.tableId)
    return row
  })
  ipcMain.handle('tables:updateRow', (_e, id: string, patch: FbRowPatch, origin?: WriteOrigin) => {
    const row = byOrigin(origin, () => updateRow(id, patch))
    onTableChanged(row?.tableId)
    return row
  })
  ipcMain.handle('tables:deleteRow', (_e, id: string, origin?: WriteOrigin) => {
    const tableId = (getDb().prepare('SELECT table_id FROM fb_rows WHERE id = ?').get(id) as { table_id: string } | undefined)?.table_id
    const ok = byOrigin(origin, () => deleteRow(id))
    onTableChanged(tableId)
    return ok
  })
  ipcMain.handle('tables:restoreRow', (_e, id: string) => {
    const row = restoreRow(id)
    onTableChanged(row?.tableId)
    return row
  })
  ipcMain.handle('tables:reorderRows', (_e, tableId: string, ids: string[]) =>
    reorderRows(tableId, ids)
  )

  // ── PlexiBrain knowledge base ────────────────────────────────────────────
  ipcMain.handle('knowledge:list', () => listKnowledge())
  ipcMain.handle('knowledge:get', (_e, id: string) => getKnowledge(id))
  // Semantic + keyword blended search (falls back to keyword with no embed key).
  ipcMain.handle('knowledge:search', (_e, query: string) => semanticSearchKnowledge(query))
  ipcMain.handle('knowledge:create', (_e, draft: KnowledgeDraft) => {
    const entry = createKnowledge(draft)
    void embedKnowledgeEntry(entry) // best-effort index; never blocks the save
    return entry
  })
  ipcMain.handle('knowledge:update', (_e, id: string, patch: KnowledgePatch) => {
    const entry = updateKnowledge(id, patch)
    if (entry) void embedKnowledgeEntry(entry)
    return entry
  })
  ipcMain.handle('knowledge:delete', (_e, id: string) => {
    deleteEmbedding('knowledge', id)
    return deleteKnowledge(id)
  })
  // Backfill embeddings for entries that lack one (called on opening PlexiBrain).
  ipcMain.handle('knowledge:reindex', () => reindexKnowledge())
  ipcMain.handle('knowledge:semanticActive', () => knowledgeSemanticActive())

  // ── PlexiMeet meetings ───────────────────────────────────────────────────
  ipcMain.handle('meetings:list', () => listMeetings())
  ipcMain.handle('meetings:get', (_e, id: string) => getMeeting(id))
  ipcMain.handle('meetings:create', (_e, draft: MeetingDraft) => createMeeting(draft))
  // DEC-130 — the microphone permission, asked of the SYSTEM. On macOS an
  // app the system has not allowed gets a working-looking stream of digital
  // silence from getUserMedia, never an error — so the recording doors ask
  // here first: the native prompt when undetermined, the plain status after.
  ipcMain.handle('media:micStatus', () => {
    if (process.platform !== 'darwin') return 'granted'
    try {
      return systemPreferences.getMediaAccessStatus('microphone')
    } catch {
      return 'unknown'
    }
  })
  ipcMain.handle('media:askMic', async () => {
    if (process.platform !== 'darwin') return true
    try {
      return await systemPreferences.askForMediaAccess('microphone')
    } catch {
      return false
    }
  })
  // M2 — the transcript as segments (SPEC-003): saved by the wrap-up after
  // per-track transcription, read by the Thread rendering and Recall.
  ipcMain.handle('meetings:saveSegments', (_e, meetingId: string, segments: TranscriptSegmentDraft[]) =>
    saveTranscriptSegments(String(meetingId), Array.isArray(segments) ? segments : [])
  )
  // M2b — the Enhance pass (SPEC-003 §3.4). The renderer validates every
  // returned span against the real segments and downgrades the unprovable.
  ipcMain.handle('ai:enhanceRecord', (_e, input: EnhanceInput) => enhanceRecord(input))
  // M3 — the commitment extractor (anchors validated renderer-side).
  ipcMain.handle('ai:extractCommitments', (_e, input: ExtractInput) => extractCommitments(input))
  // M2c — audio retention (CR-13) + export (the non-negotiable).
  ipcMain.handle('meetings:saveAudioTakes', (_e, meetingId: string, takes: AudioTakeIn[]) =>
    saveAudioTakes(String(meetingId), Array.isArray(takes) ? takes : [])
  )
  ipcMain.handle('meetings:audioInfo', (_e, meetingId: string) => audioInfo(String(meetingId)))
  // Re-transcribe fuel: the retained takes, bytes and offsets intact.
  ipcMain.handle('meetings:loadAudioTakes', (_e, meetingId: string) => loadAudioTakes(String(meetingId)))
  ipcMain.handle('meetings:keepAudio', (_e, meetingId: string, keep: boolean) =>
    setKeepAudio(String(meetingId), !!keep)
  )
  ipcMain.handle('meetings:revealAudio', (_e, meetingId: string) => revealAudio(String(meetingId)))
  ipcMain.handle('meetings:getAudioRetention', () => getAudioRetention())
  ipcMain.handle('meetings:setAudioRetention', (_e, mode: RetentionMode) => setAudioRetention(mode))
  ipcMain.handle('meetings:export', (_e, meetingId: string, format: 'markdown' | 'json') =>
    exportMeeting(String(meetingId), format === 'json' ? 'json' : 'markdown')
  )
  ipcMain.handle('meetings:segments', (_e, meetingId: string) =>
    listTranscriptSegments(String(meetingId))
  )
  // M4 — Recall: segment-level FTS across every meeting's transcript.
  ipcMain.handle('meetings:searchSegments', (_e, query: string, limit?: number) =>
    searchMeetingSegments(String(query ?? ''), typeof limit === 'number' ? limit : 12)
  )
  // M5 — prep (all database facts, no model call) + per-series prefs (Q14).
  ipcMain.handle(
    'meetings:prep',
    (_e, input: { seriesId?: string | null; excludeMeetingId?: string; invitees?: string[]; agenda?: string | null }) =>
      buildMeetingPrep(input ?? {})
  )
  ipcMain.handle('meetings:getSeriesPrefs', (_e, seriesId: string) => getSeriesPrefs(String(seriesId)))
  ipcMain.handle(
    'meetings:setSeriesPrefs',
    (_e, seriesId: string, patch: { briefs?: boolean; shareBriefs?: boolean; followBriefs?: boolean }) =>
      setSeriesPrefs(String(seriesId), patch ?? {})
  )
  ipcMain.handle('meetings:update', (_e, id: string, patch: MeetingPatch) => updateMeeting(id, patch))
  ipcMain.handle('meetings:delete', (_e, id: string) => deleteMeeting(id))

  // ── PlexiBuild apps ──────────────────────────────────────────────────────
  ipcMain.handle('apps:list', () => listApps())
  ipcMain.handle('apps:get', (_e, id: string) => getApp(id))
  ipcMain.handle('apps:create', (_e, draft: PlexiAppDraft) => createApp(draft))
  ipcMain.handle('apps:update', (_e, id: string, patch: PlexiAppPatch) => updateApp(id, patch))
  ipcMain.handle('apps:delete', (_e, id: string) => deleteApp(id))

  // ── PlexiForms forms ─────────────────────────────────────────────────────
  ipcMain.handle('forms:list', () => listForms())
  ipcMain.handle('forms:get', (_e, id: string) => getForm(id))
  ipcMain.handle('forms:create', (_e, draft: PlexiFormDraft) => createForm(draft))
  ipcMain.handle('forms:update', (_e, id: string, patch: PlexiFormPatch) => updateForm(id, patch))
  ipcMain.handle('forms:delete', (_e, id: string) => deleteForm(id))

  // ── PlexiSign signature requests ───────────────────────────────────────────
  ipcMain.handle('sign:list', () => listSignRequests())
  ipcMain.handle('sign:get', (_e, id: string) => getSignRequest(id))
  ipcMain.handle('sign:create', (_e, draft: PlexiSignDraft) => createSignRequest(draft))
  ipcMain.handle('sign:update', (_e, id: string, patch: PlexiSignPatch) => updateSignRequest(id, patch))
  ipcMain.handle('sign:delete', (_e, id: string) => deleteSignRequest(id))
  ipcMain.handle('sign:send', (_e, id: string) => sendSignRequest(id))
  ipcMain.handle('sign:sign', (_e, id: string, action: SignAction) => signSignRequest(id, action))
  ipcMain.handle('sign:decline', (_e, id: string, signerId: string, reason: string) => declineSignRequest(id, signerId, reason))
  ipcMain.handle('sign:void', (_e, id: string) => voidSignRequest(id))

  // ── plexii:// deep-link auth handoff ─────────────────────────────────────
  // The renderer calls `auth:get-pending` on mount to drain any token that
  // arrived before the window was ready (cold-start case where the user
  // clicked the brochure "Open in Plexii" button while the app wasn't
  // running). Subsequent tokens arrive via the `auth:incoming-token`
  // event broadcast from authProtocol.ts.
  ipcMain.handle('auth:get-pending', () => consumePendingAuthHandoff())
  // A sign-in this app is starting (the website's account page, SSO): its
  // one-time state, which the link back must carry to be adopted without a
  // question, and the PKCE challenge for the URL. The verifier stays in main
  // (signInNonce.ts), which alone redeems the code that comes back
  // (authCodeRedeem.ts).
  ipcMain.handle('auth:begin-sign-in', () => createSignIn())
  // Auth links that were not a sign-in to adopt (a refused code link, a /start),
  // kept for a window that wasn't ready (authProtocol.ts notify).
  ipcMain.handle('auth:take-notices', () => takeAuthNotices())
  // Same drain-pending pattern for a share deep link (plexii://share?token=...).
  ipcMain.handle('share:get-pending', () => consumePendingShareToken())
  ipcMain.handle('meet:get-pending', () => consumePendingMeetRoom())
  // "Download this desk on Plexii" (deskHandoffReceiver.ts): the visitor's copy
  // of a shared desk, waiting on Signal until someone is signed in to claim it.
  // The renderer claims it with its session and hands the bundle back here to
  // be imported under fresh ids, as the signed-in person's own.
  ipcMain.handle('deskHandoff:pending', () => pendingDeskHandoff())
  ipcMain.handle('deskHandoff:clear', (_e, id?: string) => {
    clearDeskHandoff(typeof id === 'string' ? id : undefined)
    return true
  })
  ipcMain.handle('deskHandoff:import', (_e, bundleText: string, accountId: string) =>
    importDeskHandoff(String(bundleText ?? ''), String(accountId ?? ''))
  )
  // Double-clicked .plexii-* files (F3, main/plexiiFileOpen.ts): main read each
  // one the OS handed over; the window takes them once someone is signed in and
  // brings each in as a copy (widgetFiles:import). Desktop only: the browser
  // runtime has no Finder or Explorer to hand it a file.
  ipcMain.handle('plexiiFiles:takeOpened', () => takeOpenedPlexiiFiles())
  // "Open This Room in Plexii" (liteRoomReceiver.ts): a room PlexiiLite handed
  // over, kept until someone is signed in. begin reads it, ASKS on the window
  // that called (a native sheet; the window can't answer for the person), and
  // brings it in on yes. Desktop only: the browser runtime has no PlexiiLite.
  ipcMain.handle('liteRoom:pending', () => pendingLiteRoom())
  ipcMain.handle('liteRoom:clear', (_e, id?: string) => {
    clearLiteRoom(typeof id === 'string' ? id : undefined)
    return true
  })
  ipcMain.handle('liteRoom:begin', (e, id: string) =>
    beginLiteRoom(String(id ?? ''), askWithDialog(BrowserWindow.fromWebContents(e.sender)))
  )
  ipcMain.handle('mdext:get-pending', () => consumePendingMdEditPath())

  // ── Auto-update ──────────────────────────────────────────────────────────
  // The renderer subscribes via the `update:state` event (broadcast from
  // autoUpdate.ts on every state transition). On mount the renderer
  // can read the current snapshot via `update:get-state` so it picks
  // up whatever state was missed before subscription.
  ipcMain.handle('update:get-state', () => getCurrentUpdateState())
  ipcMain.handle('update:check', () => {
    checkForUpdates()
    return { ok: true }
  })
  ipcMain.handle('update:install-and-restart', () => {
    // Flushes cookie stores (bounded) before quitAndInstall; not awaited so
    // the renderer's reply is not held behind the flush.
    void installUpdateAndRestart()
    return { ok: true }
  })
  ipcMain.handle('update:open-download', () => {
    openDownloadPage()
    return { ok: true }
  })
  ipcMain.handle('update:download-and-install', () => {
    void downloadAndInstallMacUpdate()
    return { ok: true }
  })

  // First-run detection for the "What's new" modal: did this launch follow an
  // update? Authoritative because main persists the last-run version in
  // userData (the renderer can't tell a fresh install from an upgrade).
  ipcMain.handle('app:get-launch-info', () => getLaunchInfo())
  // Bring the main window to the front (used when a desktop notification is clicked).
  ipcMain.handle('app:focus-window', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })
  // App-wide text size: drive Chromium page zoom so every surface (menus, lists,
  // labels, buttons) scales together. Clamped to a sensible range.
  ipcMain.handle('app:setZoomFactor', (_e, factor: number) => {
    const f = typeof factor === 'number' && factor >= 0.8 && factor <= 2 ? factor : 1
    for (const win of BrowserWindow.getAllWindows()) win.webContents.setZoomFactor(f)
  })

  // ── Desk pop-ups ─────────────────────────────────────────────────────────
  // Sign-in / scripted web pop-ups hosted as WebContentsViews on the desk
  // (deskPopups.ts). The renderer draws each card and reports its content slot;
  // main places the native view over it. Only the app's own renderer can reach
  // these — a pop-up page has no preload, and the error boundary refuses any
  // other sender.
  ipcMain.handle('deskPopup:list', () => listDeskPopups())
  ipcMain.handle('deskPopup:setBounds', (_e, id: string, rect: PopupRect) => setDeskPopupBounds(id, rect))
  ipcMain.handle('deskPopup:focus', (_e, id: string) => focusDeskPopup(id))
  ipcMain.handle('deskPopup:close', (_e, id: string) => closeDeskPopup(id))
  ipcMain.handle('deskPopup:openExternal', (_e, id: string) => openDeskPopupExternally(id))
  ipcMain.handle('deskPopup:getMode', () => getDeskPopupMode())
  ipcMain.handle('deskPopup:setNativeMode', (_e, native: boolean) => setDeskPopupNativeMode(native))

  // ── Folders on this Mac ──────────────────────────────────────────────────
  // PlexiiLite's rooms and files on the person's own folders (macFolders.ts): Mac only ('unavailable' elsewhere).
  // The Files door reports the slot it keeps for them; main places the folders' page over it, or hides it.
  ipcMain.handle('macFolders:status', () => macFoldersStatus())
  ipcMain.handle('macFolders:show', (e, rect: MacFoldersRect | null) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    return win ? showMacFolders(win, rect) : macFoldersStatus()
  })
  ipcMain.handle('macFolders:hide', () => hideMacFolders())
  ipcMain.handle('macFolders:cover', () => coverMacFolders())
  ipcMain.handle('macFolders:restart', (e, rect: MacFoldersRect | null) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    return win ? restartMacFolders(win, rect) : macFoldersStatus()
  })

  // ── Connected-app sessions ───────────────────────────────────────────────
  // Settings → Advanced → "Keep connected apps signed in between launches"
  // (sessionPersistence.ts), and the renderer's one-line report that an app it
  // had seen signed in has landed on a sign-in page. The report is logged as
  // origin + path and cookie COUNTS only — never a query string or a cookie.
  ipcMain.handle('session:getKeepSignedIn', () => getKeepSignedInState())
  ipcMain.handle('session:setKeepSignedIn', (_e, keep: boolean) => setKeepSignedIn(keep === true))
  ipcMain.handle('session:reportSignedOut', (_e, appId: string, url: string, signal: string) =>
    logConnectedAppSignedOut(appId, url, signal)
  )

  // ── Settings: API-key vault ──────────────────────────────────────────────
  // Replaces the old "edit projects/focusbuddy/.env and restart" flow with
  // an in-app form. Plaintext never crosses the IPC boundary on read —
  // the renderer only sees `{ hasKey, last4 }` so the UI can render a
  // "set" / "•••• abcd" badge. Saving and testing accept plaintext one-way.

  ipcMain.handle('settings:encryptionAvailable', () => encryptionAvailable())

  // Turn a nodemailer/SMTP send failure into a short, human message. The auth
  // case is the common one — Gmail and friends reject a normal password and
  // need an app-specific one, the same as the IMAP side.
  function explainSendError(err: unknown): string {
    const e = (err ?? {}) as { code?: string; responseCode?: number; message?: string }
    const msg = [e.code, e.message].filter(Boolean).join(' ')
    if (e.code === 'EAUTH' || e.responseCode === 535 || /auth|credential|password|535/i.test(msg)) {
      return 'The mail server rejected the login when sending. Gmail, iCloud and Fastmail need an app-specific password, not your normal one.'
    }
    if (e.code === 'EENVELOPE' || /no recipients|envelope/i.test(msg)) {
      return 'The server rejected the recipients. Check the To, Cc and Bcc addresses.'
    }
    if (/ECONNECTION|ETIMEDOUT|ECONNREFUSED|timeout|ESOCKET| EDNS|ENOTFOUND/i.test(msg)) {
      return 'Could not reach the sending server. Check your connection and try again.'
    }
    return e.message || 'Sending failed.'
  }

  // ── Mail (IMAP) ────────────────────────────────────────────────────────
  // The user's own mailbox, connected directly from the desktop. The renderer
  // only ever sees host/port/user (never the password), proposes a config to
  // save+test, and asks for the message list / one full message on demand.
  // Resolve the connected account, renewing an expiring OAuth access token
  // first. Every handler below goes through this rather than getFull(), because
  // an access token only lasts about an hour and a stale one comes back from
  // the server as a bare authentication failure.
  type MailConfigResult =
    | { ok: true; config: MailAccountConfig }
    | { ok: false; error: string }

  async function currentMailAccount(): Promise<MailConfigResult> {
    try {
      const config = mailAccount.getFull()
      if (!config) return { ok: false, error: 'No mail account connected.' }
      return { ok: true, config }
    } catch (err) {
      // A failed refresh means the grant is genuinely gone. Say so plainly
      // instead of reporting an empty inbox as if the mailbox were fine.
      return { ok: false, error: (err as Error).message }
    }
  }

  ipcMain.handle('mail:getAccount', () => mailAccount.getPublic())

  // mail:oauthProviders and mail:oauthConnect handlers temporarily removed for
  // the 4.1.1 release: their ../mail/oauth and ../mail/oauthProviders modules
  // were referenced but not committed. Re-add both handlers together with those
  // modules (see the NOTE at the imports above).

  ipcMain.handle('mail:saveAccount', async (_e, config: MailAccountConfig) => {
    try {
      // Verify the credentials before persisting, so a typo never silently
      // saves a broken account.
      const result = await testMailConnection(config)
      if (!result.ok) return result
      mailAccount.save(config)
      // Drop any warm connection so the next fetch reconnects with the
      // just-saved credentials (a password change keeps the same host/user),
      // and forget the learned tone — it was sampled from the old mailbox.
      resetMailConnection()
      resetToneCache()
      return { ok: true as const, account: mailAccount.getPublic() }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })

  ipcMain.handle('mail:testAccount', async (_e, config: MailAccountConfig) => {
    return testMailConnection(config)
  })

  ipcMain.handle('mail:clearAccount', () => {
    mailAccount.clear()
    // Close the live socket and forget the learned tone — the account they both
    // belonged to is gone.
    resetMailConnection()
    resetToneCache()
    return { ok: true as const }
  })

  ipcMain.handle('mail:list', async (e, limit?: number, beforeUid?: number) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    const config = acc.config
    try {
      const page = await listInbox(config, { limit: limit ?? 40, beforeUid })
      const items = page.items
      // Record every page in the local store, INCLUDING the backwards-paged ones.
      // The store is the whole point of paging back: notifications and the search
      // cache below are about what is NEW, but history is about what is old, and a
      // message scrolled past in March is exactly what a question in June is about.
      // Cheap — the listing already happened.
      try {
        ingestHeaderPage(items, config)
      } catch {
        // A store write must never fail a mail listing: the UI does not depend on
        // it, and the next page upserts the same rows again.
      }
      // Only the first page is news. Paging BACKWARDS through old mail would
      // otherwise announce long-read messages as new arrivals and overwrite the
      // search cache with an older slice of the mailbox, so everything below is
      // scoped to a fetch with no cursor.
      if (beforeUid !== undefined) {
        return { ok: true as const, items, hasMore: page.hasMore, nextCursor: page.nextCursor, total: page.total }
      }
      // New-mail detection: any unseen uid we have not announced yet fires one
      // OS notification (batched: one banner per fetch, not one per message).
      // The cache also powers global-search mail hits (search.ts).
      const fresh = items.filter((m) => !m.seen && !announcedMailUids.has(m.uid))
      if (announcedMailUids.size > 0 && fresh.length > 0) {
        const first = fresh[0]
        const title = fresh.length === 1 ? `Mail from ${first.fromName || first.fromAddress}` : `${fresh.length} new emails`
        const body = fresh.length === 1 ? first.subject || '(no subject)' : fresh.map((f) => f.subject || '(no subject)').slice(0, 3).join(' · ')
        try {
          e.sender.send('mail:newMail', { title, body, uid: first.uid })
        } catch {
          // window gone — skip
        }
      }
      for (const m of items) if (!m.seen) announcedMailUids.add(m.uid)
      setMailSearchCache(items)
      // Fill bodies in behind the listing, newest first and on a budget. NOT
      // awaited: a mail list must not wait on a dozen round trips, and whatever
      // this pass misses stays queued because body_at is still NULL.
      void backfillBodies(config).catch(() => {
        // Offline, or the server refused. The next listing tries again.
      })
      return { ok: true as const, items, hasMore: page.hasMore, nextCursor: page.nextCursor, total: page.total }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })

  ipcMain.handle('mail:get', async (_e, uid: number) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    try {
      const message = await getMessage(acc.config, uid)
      if (!message) return { ok: false as const, error: 'Message not found.' }
      return { ok: true as const, message }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })

  // Search the LOCAL store, not IMAP. Instant, works offline, and covers the body
  // and attachment text of everything the sweep has read — an IMAP SEARCH cannot
  // look inside a PDF. Coverage is returned alongside, because a store that has
  // read 200 of 4,000 messages must not answer as though it searched the mailbox.
  ipcMain.handle(
    'mail:searchStored',
    (
      _e,
      query: string,
      filter?: MailSearchFilter,
      opts?: { limit?: number; beforeDate?: number }
    ) => {
      const accountKey = getMailAccountKey()
      if (!accountKey) return { ok: false as const, error: 'No mail account connected.' }
      try {
        const hits = searchStoredMail(getDb() as never, query ?? '', {
          accountKey,
          limit: opts?.limit ?? 60,
          beforeDate: opts?.beforeDate,
          filter
        })
        const items = hits.map((h) => ({
          uid: h.message.uid,
          fromName: h.message.fromName,
          fromAddress: h.message.fromAddress,
          subject: h.message.subject,
          date: h.message.date,
          seen: h.message.seen,
          flagged: h.message.flagged,
          hasAttachments: h.message.hasAttachments,
          // The threading + unsubscribe fields too, so a result renders through the
          // same list, threading and tag-scoping as a live listing.
          messageId: h.message.messageId,
          inReplyTo: h.message.inReplyTo,
          references: h.message.references,
          unsubscribe: h.message.unsubscribe,
          oneClickUnsubscribe: h.message.oneClickUnsubscribe,
          // What matched, so a result row can show why it is there.
          snippet: (h.message.bodyText ?? '').replace(/\s+/g, ' ').slice(0, 180)
        }))
        return { ok: true as const, items, coverage: mailSyncProgress() }
      } catch (err) {
        return { ok: false as const, error: (err as Error).message }
      }
    }
  )

  // The messages behind a pinned mail-thread widget, read from the LOCAL store.
  //
  // Local on purpose: it is what makes the widget durable. A desk holding a pointer
  // into a live mailbox goes blank the day the message is archived, and the whole
  // point of putting the lease on the desk is that it stays there.
  ipcMain.handle(
    'mail:storedThread',
    (
      _e,
      content: {
        mode?: 'one' | 'thread'
        uids?: number[]
        rootMessageId?: string | null
        accountKey?: string
      }
    ) => {
      // The pinned account wins. Resolving against the connected mailbox would
      // orphan the widget the moment a different account is connected, and would
      // refuse to render anything at all with no mailbox connected -- both wrong
      // for a widget whose entire promise is that the email stays on the desk.
      const pinned = content?.accountKey?.trim().toLowerCase()
      const accountKey = pinned || getMailAccountKey()
      if (!accountKey) return { ok: false as const, error: 'No mail account connected.' }
      try {
        const rows = storedThread(getDb() as never, {
          accountKey,
          mode: content?.mode === 'thread' ? 'thread' : 'one',
          uids: Array.isArray(content?.uids) ? content.uids.filter((u) => Number.isSafeInteger(u)) : [],
          rootMessageId: content?.rootMessageId ?? null
        })
        return {
          ok: true as const,
          messages: rows.map((m) => ({
            uid: m.uid,
            fromName: m.fromName,
            fromAddress: m.fromAddress,
            toText: m.toText,
            subject: m.subject,
            date: m.date,
            seen: m.seen,
            hasAttachments: m.hasAttachments,
            // The body is the document. null means the sweep has not fetched it
            // yet, which the widget reports rather than rendering as blank.
            bodyText: m.bodyText,
            attachments: getStoredAttachments(getDb() as never, m.uid, { accountKey }).map((a) => ({
              filename: a.filename,
              contentType: a.contentType,
              sizeBytes: a.sizeBytes
            }))
          }))
        }
      } catch (err) {
        return { ok: false as const, error: (err as Error).message }
      }
    }
  )

  ipcMain.handle('mail:archive', async (_e, uid: number) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    try {
      await archiveMessage(acc.config, uid)
      return { ok: true as const }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })
  // ── AI inbox triage (propose only) ──────────────────────────────────────
  // Nothing in this block acts on its own. `mail:triage` returns a PLAN; the
  // renderer shows it and the person applies what they agree with, one row at a
  // time, through the ordinary move/trash/spam handlers below.
  ipcMain.handle('mail:createCategory', async (_e, path: string) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    if (!isUsableCategoryName(path)) {
      return { ok: false as const, error: `"${path}" is not a category name this can create.` }
    }
    try {
      const r = await createMailbox(acc.config, path)
      return { ok: true as const, ...r }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })
  ipcMain.handle('mail:move', async (_e, uid: number, target: string) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    try {
      await moveMessage(acc.config, uid, target)
      return { ok: true as const }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })
  ipcMain.handle('mail:trash', async (_e, uid: number) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    try {
      await trashMessage(acc.config, uid)
      return { ok: true as const }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })
  ipcMain.handle('mail:spam', async (_e, uid: number) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    try {
      await junkMessage(acc.config, uid)
      return { ok: true as const }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })
  ipcMain.handle('mail:triage', async (_e, limit?: number) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    try {
      const [page, folders] = await Promise.all([
        listInbox(acc.config, { limit: Math.min(Math.max(1, limit ?? TRIAGE_BATCH), TRIAGE_BATCH) }),
        listMailboxes(acc.config)
      ])
      const messages = page.items.map((m) => ({
        uid: m.uid,
        fromName: m.fromName,
        fromAddress: m.fromAddress,
        subject: m.subject,
        date: m.date,
        seen: m.seen,
        hasUnsubscribe: Boolean(m.unsubscribe)
      }))
      const r = await triageInbox(
        messages,
        folders.filter((f) => !f.reserved).map((f) => f.path),
        // The same key path every other AI feature uses; no key is an honest
        // "cannot", not an empty plan.
        liveTriageDeps(() => clientForKey(resolveAnthropicKey(), getModelClient) as never)
      )
      // The unsubscribe target rides back with the plan so the renderer can
      // show WHERE it would send them — an opt-out you cannot see the
      // destination of is one you should not be asked to approve.
      const unsubTargets = Object.fromEntries(
        page.items.filter((m) => m.unsubscribe).map((m) => [m.uid, m.unsubscribe])
      )
      return { ...r, unsubTargets }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })
  ipcMain.handle('mail:markSeen', async (_e, uid: number) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    try {
      await markSeen(acc.config, uid)
      return { ok: true as const }
    } catch (err) {
      return { ok: false as const, error: (err as Error).message }
    }
  })

  ipcMain.handle(
    'mail:suggestReply',
    async (
      _e,
      incoming: { subject: string; from: string; body: string },
      trail?: Array<{ from: string; date?: number; body: string }>
    ) => {
      const acc = await currentMailAccount()
      if (!acc.ok) return { ok: false as const, error: acc.error }
      try {
        return await suggestReply(
          acc.config,
          {
            subject: incoming?.subject ?? '',
            from: incoming?.from ?? '',
            body: incoming?.body ?? ''
          },
          // Defensive: the trail crosses IPC, so each entry is normalised
          // rather than trusted into the prompt.
          Array.isArray(trail)
            ? trail
                .filter((m) => m && typeof m.body === 'string')
                .map((m) => ({
                  from: String(m.from ?? ''),
                  date: typeof m.date === 'number' ? m.date : undefined,
                  body: String(m.body ?? '')
                }))
            : undefined
        )
      } catch (err) {
        return { ok: false as const, error: (err as Error).message }
      }
    }
  )

  ipcMain.handle('mail:send', async (_e, input: MailSendInput) => {
    const acc = await currentMailAccount()
    if (!acc.ok) return { ok: false as const, error: acc.error }
    const to = (input.to ?? []).map((a) => a.trim()).filter(Boolean)
    if (to.length === 0) {
      return { ok: false as const, error: 'Add at least one recipient.' }
    }
    try {
      await sendMail(acc.config, {
        to,
        cc: (input.cc ?? []).map((a) => a.trim()).filter(Boolean),
        bcc: (input.bcc ?? []).map((a) => a.trim()).filter(Boolean),
        subject: input.subject ?? '',
        text: input.text ?? '',
        inReplyTo: input.inReplyTo,
        references: input.references
      })
      return { ok: true as const }
    } catch (err) {
      return { ok: false as const, error: explainSendError(err) }
    }
  })

  // Lets the renderer know it is the side-by-side preview build, so sync
  // layers can refuse to run against the production backend (the preview must
  // never touch existing accounts' synced data).
  ipcMain.handle('app:isPreviewBuild', () =>
    detectPreviewBuild({ plexiAppEnv: process.env['PLEXI_APP'], execPath: process.execPath, appName: app.getName() })
  )

  // Native window background follows the renderer theme so occlusion
  // recovery, resizes and webview surface churn expose the right colour
  // instead of flashing the hardcoded light cream over a dark desk.
  ipcMain.handle('app:setBackgroundColor', (e, hex: string) => {
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return false
    const win = BrowserWindow.fromWebContents(e.sender)
    try {
      win?.setBackgroundColor(hex)
      return true
    } catch {
      return false
    }
  })

  // The renderer mirrors a compact chat-conversation snapshot so the AI
  // prompt builder can surface real conversation ids for post-chat drafts.
  ipcMain.handle('ai:setConversationSnapshot', (_e, convs: Array<{ id: string; label: string }>) => {
    setConversationSnapshot(Array.isArray(convs) ? convs : [])
    return true
  })

  // ── Global search ───────────────────────────────────────────────────────
  ipcMain.handle('search:query', (_e, q: string) => searchAll(typeof q === 'string' ? q : ''))

  // ── Office documents (doc / sheet / slides) ─────────────────────────────
  ipcMain.handle('documents:list', () => listDocuments())
  ipcMain.handle('documents:get', (_e, id: string) => getDocument(id))
  ipcMain.handle('documents:create', (_e, draft: DocumentDraft, origin?: WriteOrigin) => {
    const doc = byOrigin(origin, () => createDocument(draft))
    void embedDocument(doc.id) // best-effort index; never blocks the save
    return doc
  })
  ipcMain.handle('documents:update', (_e, id: string, patch: DocumentPatch, snapshotLabel?: string, origin?: WriteOrigin) => {
    // A widget file's body has one writer (db/widgetFiles), which keeps its desk
    // instances and its name source in step. A generic document update — a
    // rename from a document list, or a body from a sync path — is translated.
    const existing = getDocument(id)
    if (existing?.docType === 'widget') {
      const body = patch.body ? parseWidgetFileBody(patch.body) : null
      byOrigin(origin, () =>
        updateWidgetFile(id, {
          title: patch.title,
          content: body?.content,
          color: body ? body.color : undefined
        })
      )
      return getDocument(id)
    }
    const doc = byOrigin(origin, () => updateDocument(id, patch))
    if (doc) {
      void embedDocument(doc.id)
      // Version history: body saves accrue periodic snapshots (interval-gated
      // and deduped inside captureDocSnapshot, so this is cheap to call). A
      // label (e.g. "AI edit") bypasses the interval gate so the entry is
      // distinguishable in the history panel.
      if (patch.body !== undefined) captureDocSnapshot(id, snapshotLabel ?? '')
    }
    return doc
  })
  // "Delete" from the editors and the Documents list is a soft-delete into the
  // Documents Trash — the menu item says "Move to trash" and now means it.
  // Permanent removal is only the Trash view's explicit "Delete forever".
  ipcMain.handle('documents:delete', (_e, id: string, origin?: WriteOrigin) => {
    bumpAnswerCacheVersion() // the doc set changed — invalidate cached answers
    const ok = byOrigin(origin, () => trashDocument(id))
    reindexDocumentChunks(id) // the doc is now trashed: its chunks come out
    return ok
  })
  // A CONDITIONAL body write, for the editors.
  //
  // Separate from documents:update rather than a flag on it, because `update`
  // answers with the document or null and a refusal has to be told apart from
  // "no such document" — a caller that cannot tell them apart will either
  // destroy work or report a missing file. This one answers with the reason and,
  // when the body has moved on, with the body that is actually stored, so the
  // editor can offer a real choice.
  //
  // documents:update stays the unconditional path, which is right for a writer
  // that is not holding an older copy of the body: an import, a snapshot
  // restore, an AI edit that reads and writes in one step.
  ipcMain.handle(
    'documents:updateBody',
    (_e, id: string, body: DocumentPatch['body'], expectedBodyRev: number, snapshotLabel?: string) => {
      const res = updateDocumentBody(id, body as NonNullable<DocumentPatch['body']>, expectedBodyRev)
      if (res.ok) {
        void embedDocument(res.doc.id)
        captureDocSnapshot(res.doc.id, snapshotLabel ?? '')
      }
      return res
    }
  )
  ipcMain.handle('documents:listTrashed', () => listTrashedDocuments())

  // ── Widget files (docs/widget-files.md) ─────────────────────────────────
  // A widget that exists without a desk. Stored as a documents row (doc_type
  // 'widget'), so trash/restore/purge are the documents:* channels above; these
  // are the operations specific to the widget body and its desk instances.
  ipcMain.handle(
    'widgetFiles:create',
    (_e, draft: WidgetFileDraft, opts?: { defaultContent?: string }) => {
      bumpAnswerCacheVersion()
      return createWidgetFile(draft, { defaultContent: opts?.defaultContent })
    }
  )
  ipcMain.handle('widgetFiles:get', (_e, id: string) => getWidgetFile(id))
  ipcMain.handle('widgetFiles:list', () => listWidgetFiles())
  ipcMain.handle('widgetFiles:update', (_e, id: string, patch: WidgetFilePatch) => updateWidgetFile(id, patch))
  ipcMain.handle('widgetFiles:instances', (_e, id: string) => listWidgetFileInstances(id))
  ipcMain.handle('widgetFiles:placements', (_e, ids: string[]) => listWidgetFilePlacements(Array.isArray(ids) ? ids : []))
  ipcMain.handle('widgetFiles:place', (_e, id: string, at: PlacementDraft) => placeWidgetFile(id, at))
  ipcMain.handle(
    'widgetFiles:createAndPlace',
    (_e, draft: WidgetFileDraft, at: PlacementDraft, opts?: { defaultContent?: string }) => {
      bumpAnswerCacheVersion()
      return createAndPlaceWidgetFile(draft, at, { defaultContent: opts?.defaultContent })
    }
  )
  ipcMain.handle('widgetFiles:promote', (_e, widgetId: string) => promoteWidgetToFile(widgetId))
  ipcMain.handle('widgetFiles:trash', (_e, id: string) => {
    bumpAnswerCacheVersion()
    const ok = trashWidgetFile(id)
    reindexDocumentChunks(id)
    return ok
  })
  ipcMain.handle('widgetFiles:export', async (_e, id: string) => {
    const env = exportWidgetFile(id)
    if (!env) return { ok: false as const, error: 'That work widget file no longer exists.' }
    const win = BrowserWindow.getFocusedWindow()
    const opts = { defaultPath: widgetFileExportName({ kind: env.kind, title: env.title }) }
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return { ok: false as const, canceled: true as const }
    await writeFile(res.filePath, JSON.stringify(env, null, 2), 'utf8')
    return { ok: true as const, path: res.filePath }
  })
  ipcMain.handle('widgetFiles:import', async (_e, input?: { path?: string; text?: string; parentId?: string | null }) => {
    let text = input?.text
    if (text === undefined) {
      let path = input?.path
      if (!path) {
        const win = BrowserWindow.getFocusedWindow()
        const opts = {
          properties: ['openFile' as const],
          filters: [
            {
              name: 'Plexii files',
              extensions: [...Object.values(WIDGET_FILE_TYPES), ...Object.values(DOCUMENT_FILE_TYPES)].map((t) => t!.ext.slice(1))
            }
          ]
        }
        const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
        if (res.canceled || !res.filePaths[0]) return { ok: false as const, canceled: true as const }
        path = res.filePaths[0]
      }
      try {
        text = await readFile(path, 'utf8')
      } catch {
        return { ok: false as const, error: 'That file could not be read.' }
      }
    }
    // A work widget file or, since F1, an Office document file (.plexii-doc …).
    const result = importPlexiiFileText(text, input?.parentId ?? null)
    if (!result.ok) return result
    bumpAnswerCacheVersion()
    if (result.kind === 'document') void embedDocument(result.document.id) // as documents:create does
    return result
  })
  // The exact text of a .plexii-* file for a work widget file or an Office
  // document, for whoever writes it somewhere (PlexiiLite's widget host posts it
  // back to its file). The web worker answers the same channel.
  ipcMain.handle('widgetFiles:exportText', (_e, ref: { fileId?: string; documentId?: string }) => exportPlexiiFileText(ref))
  ipcMain.handle('documents:restore', (_e, id: string) => {
    const ok = restoreDocument(id)
    if (ok) void embedDocument(id) // back into semantic search, best-effort
    return ok
  })
  ipcMain.handle('documents:purge', (_e, id: string) => {
    deleteEmbedding('document', id)
    bumpAnswerCacheVersion() // the doc set changed — invalidate cached answers
    const ok = deleteDocument(id)
    reindexDocumentChunks(id)
    return ok
  })
  // Version history.
  ipcMain.handle('documents:listSnapshots', (_e, docId: string) => listDocSnapshots(docId))
  ipcMain.handle('documents:restoreSnapshot', (_e, snapshotId: string) => {
    const doc = restoreDocSnapshot(snapshotId)
    if (doc) void embedDocument(doc.id)
    return doc
  })
  // Local-document comments (live docs keep theirs on the signal server).
  ipcMain.handle('docComments:list', (_e, docId: string) => listDocComments(docId))
  ipcMain.handle(
    'docComments:add',
    (
      _e,
      input: {
        docId: string
        body: string
        author: string
        anchorId?: string | null
        anchor?: string | null
        parentId?: string | null
      }
    ) => addDocComment(input)
  )
  ipcMain.handle('docComments:resolve', (_e, id: string, resolved: boolean) => resolveDocComment(id, resolved))
  // Save a RE-FOUND anchor. The body changed by a path with no transaction to
  // map through, the stored range no longer held the comment's quote, and the
  // text was found again elsewhere: writing it back means the next open does
  // not search again.
  ipcMain.handle('docComments:setAnchor', (_e, id: string, anchor: string | null) => setDocCommentAnchor(id, anchor))
  ipcMain.handle('documents:reindex', () => reindexDocuments())
  ipcMain.handle('documents:semanticActive', () => documentSemanticActive())
  // Local-model document enrichment (Ollama). Status lets the UI show honestly
  // whether local AI is available; enrichAll distils every document into metadata
  // and then reindexes so the enriched summary/keywords feed the vectors too.
  ipcMain.handle('ai:localModelStatus', () => localModelStatus())
  ipcMain.handle('documents:metadata', (_e, docId: string) => getDocMetadata(docId))
  ipcMain.handle('documents:enrich', (_e, docId: string) => enrichDocument(docId))
  // What the assistant can actually see, so the settings surface can state it
  // rather than leaving a half-indexed workspace looking like a whole one.
  ipcMain.handle('brain:coverage', () => brainCoverage())
  ipcMain.handle('documents:enrichAll', async (_e, force?: boolean) => {
    const res = await enrichAllDocuments(force === true)
    // Refresh vectors so the freshly-enriched metadata lands in the embeddings
    // that retrieval ranks on. Best-effort: a missing embedder just leaves the
    // metadata for the grounding header, which still helps.
    if (res.enriched > 0) await reindexDocuments(true).catch(() => ({ embedded: 0 }))
    return res
  })

  // Persisted AI-assistant chat history (local, free-standing conversations) —
  // backs the Focus-Mode chat surface.
  ipcMain.handle('aiChat:listConversations', () => listAiChatConversations())
  ipcMain.handle('aiChat:getConversation', (_e, id: string) => getAiChatConversation(id))
  ipcMain.handle(
    'aiChat:createConversation',
    (
      _e,
      input: {
        taskId: string | null
        title?: string
        context?: AiChatConversationContext | null
        mode?: import('@shared/types').AiChatMode
        webSearch?: boolean
      }
    ) => createAiChatConversation(input)
  )
  ipcMain.handle(
    'aiChat:setConversationMode',
    (_e, id: string, mode: import('@shared/types').AiChatMode) => setAiChatConversationMode(id, mode)
  )
  ipcMain.handle(
    'aiChat:setConversationWebSearch',
    (_e, id: string, on: boolean) => setAiChatConversationWebSearch(id, !!on)
  )
  ipcMain.handle(
    'aiChat:appendMessage',
    (
      _e,
      conversationId: string,
      message: {
        role: 'user' | 'assistant' | 'system'
        content: string
        ts: number
        proposals?: ActionProposal[]
        applied?: Record<string, AppliedProposal>
        sources?: ChatSource[]
        question?: ChatQuestion | null
        trace?: StoredTrace | null
        mentions?: ChatMentionRef[]
        blocks?: ChatUiBlock[]
        grounding?: AnswerGrounding | null
      }
    ) => appendAiChatMessage(conversationId, message)
  )
  ipcMain.handle(
    'aiChat:setMessageApplied',
    (_e, conversationId: string, messageId: string, applied: Record<string, AppliedProposal>) =>
      setAiChatMessageApplied(messageId, conversationId, applied)
  )
  ipcMain.handle('aiChat:deleteConversation', (_e, id: string) => deleteAiChatConversation(id))
  ipcMain.handle(
    'aiChat:linkDesk',
    (_e, conversationId: string, taskId: string, makePrimary?: boolean) =>
      linkAiChatDesk(conversationId, taskId, makePrimary)
  )

  // People the renderer has genuinely fetched from the signal server, handed to
  // the main process so @-mentions can resolve one (Phase 4.7). Same shape as
  // the mail search cache: main knows only what the app actually loaded.
  ipcMain.handle('people:setDirectory', (_e, people: DirectoryPerson[]) =>
    setPeopleDirectory(Array.isArray(people) ? people : [])
  )
  // DEC-144: who is signed in, so team-workspace Focus can show YOUR tasks.
  ipcMain.handle('people:setSelf', (_e, accountId: string | null) =>
    setSelfAccountId(typeof accountId === 'string' ? accountId : null)
  )

  // PlexiProjects: project plans, the Gantt schedule, dependencies and reschedule.
  ipcMain.handle('projects:list', () => listProjectSummaries())
  ipcMain.handle('projects:plan', (_e, projectId: string) => getProjectPlan(projectId))
  ipcMain.handle('projects:setTaskPlan', (_e, taskId: string, patch: PlanTaskPatch) =>
    setTaskPlan(taskId, patch)
  )
  ipcMain.handle('projects:addDep', (_e, predId: string, succId: string, type?: DepType, lag?: number) =>
    addDependency(predId, succId, type ?? 'FS', lag ?? 0)
  )
  ipcMain.handle('projects:setDep', (_e, predId: string, succId: string, type: DepType, lag: number) =>
    setDependency(predId, succId, type, lag)
  )
  ipcMain.handle('projects:removeDep', (_e, predId: string, succId: string) =>
    removeDependency(predId, succId)
  )
  ipcMain.handle('projects:reschedule', (_e, projectId: string) => rescheduleProject(projectId))
  ipcMain.handle('projects:captureBaseline', (_e, projectId: string, name: string) => captureBaseline(projectId, name))
  ipcMain.handle('projects:getCalendar', (_e, projectId: string) => loadProjectCalendar(projectId))
  ipcMain.handle('projects:setCalendar', (_e, projectId: string, cal: WorkingCalendar) => saveProjectCalendar(projectId, cal))
  ipcMain.handle('projects:level', (_e, projectId: string) => levelResources(projectId))
  ipcMain.handle('projects:exportXml', async (_e, projectId: string) => {
    const plan = getProjectPlan(projectId)
    const xml = toProjectXml(plan)
    const parent = BrowserWindow.getFocusedWindow()
    const safe = (plan.title || 'project').replace(/[^a-z0-9-_ ]/gi, '').trim() || 'project'
    const opts = {
      title: 'Export to Microsoft Project (XML)',
      defaultPath: `${safe}.xml`,
      filters: [{ name: 'Microsoft Project XML', extensions: ['xml'] }]
    }
    const { canceled, filePath } = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts)
    if (canceled || !filePath) return { ok: false as const, canceled: true as const }
    try {
      await writeFile(filePath, xml, 'utf8')
      return { ok: true as const, path: filePath }
    } catch (e) {
      return { ok: false as const, error: (e as Error).message }
    }
  })

  // PlexiReports: scheduled, AI-narrated reports over your tables.
  ipcMain.handle('reports:list', () => listReports())
  ipcMain.handle('reports:get', (_e, id: string) => getReport(id))
  ipcMain.handle('reports:create', (_e, draft: ReportDraft) => createReport(draft))
  ipcMain.handle('reports:update', (_e, id: string, patch: ReportPatch) => updateReport(id, patch))
  ipcMain.handle('reports:delete', (_e, id: string) => deleteReport(id))
  ipcMain.handle('reports:generate', (_e, id: string) => generateReport(id))
  ipcMain.handle('reports:runDue', () => runDueReports())

  // PlexiFlow: trigger-and-action automations across the workspace.
  ipcMain.handle('flows:list', () => listFlows())
  ipcMain.handle('flows:get', (_e, id: string) => getFlow(id))
  ipcMain.handle('flows:create', (_e, draft: FlowDraft) => createFlow(draft))
  ipcMain.handle('flows:update', (_e, id: string, patch: FlowPatch) => updateFlow(id, patch))
  ipcMain.handle('flows:delete', (_e, id: string) => deleteFlow(id))
  ipcMain.handle('flows:run', (_e, id: string) => runFlow(id))
  ipcMain.handle('flows:runDue', () => runDueFlows())

  // PlexiAPI: the local REST server and its scoped tokens. Off by default; the
  // server only ever binds to 127.0.0.1.
  function apiStatus(): { enabled: boolean; port: number; host: string; running: boolean } {
    const cfg = getApiConfig()
    return { enabled: cfg.enabled, port: cfg.port, host: '127.0.0.1', running: isApiServerRunning() }
  }
  ipcMain.handle('api:status', () => apiStatus())
  ipcMain.handle('api:setEnabled', async (_e, enabled: boolean) => {
    setApiConfig({ enabled })
    if (enabled) {
      const r = await startApiServer(getApiConfig().port)
      if (!r.ok) {
        setApiConfig({ enabled: false })
        return { ...apiStatus(), error: r.error }
      }
    } else {
      await stopApiServer()
    }
    return apiStatus()
  })
  ipcMain.handle('api:setPort', async (_e, port: number) => {
    if (!isValidApiPort(port)) return { ...apiStatus(), error: 'Port must be a whole number between 1024 and 65535.' }
    if (isApiServerRunning()) {
      // Rebind atomically: try the new port before committing it, and fall back
      // to the previous port on failure so the server is never left down.
      const previous = getApiConfig().port
      await stopApiServer()
      const r = await startApiServer(port)
      if (!r.ok) {
        await startApiServer(previous)
        return { ...apiStatus(), error: r.error }
      }
      setApiConfig({ port })
    } else {
      setApiConfig({ port })
    }
    return apiStatus()
  })
  // PlexiMarketplace: built-in starter templates applied with one click.
  ipcMain.handle('marketplace:apply', (_e, key: string) => applyTemplate(key))

  ipcMain.handle('api:listTokens', () => listTokens())
  ipcMain.handle('api:createToken', (_e, name: string, scopes: ApiScope[]) => createToken(name, scopes))
  ipcMain.handle('api:revokeToken', (_e, id: string) => revokeToken(id))
  // Bring the server up if the user enabled it in a previous session.
  void initApiServer()
  ipcMain.handle(
    'documents:upsert',
    (
      _e,
      input: {
        id: string
        docType: FbDocument['docType']
        title: string
        body: FbDocument['body']
        archived?: boolean
        updatedAt?: number
      }
    ) => {
      const doc = upsertDocument(input)
      if (doc) void embedDocument(doc.id)
      return doc
    }
  )
  ipcMain.handle(
    'documents:generate',
    (_e, input: { docType: DocType; prompt: string; audience?: string }) => {
      // Designs and artwork have their own paths (design:generateContent, and
      // the draw studio's own tools); this handler covers the text-document
      // kinds only. Saying so plainly beats generating a body for a schema the
      // model would get wrong.
      if (input.docType === 'design') {
        return Promise.resolve({ ok: false, error: 'Designs are generated through the design tools.' })
      }
      if (input.docType === 'draw') {
        // Artwork IS generated from a prompt now — in the studio, through
        // draw:generate, because it previews the result and applies it to a
        // layer rather than replacing a document body wholesale.
        return Promise.resolve({
          ok: false,
          error: 'Open the drawing and use PlexiiAssist in the studio to generate artwork.'
        })
      }
      if (input.docType === 'widget') {
        return Promise.resolve({ ok: false, error: 'Work widget files are created from the Work widgets menu or by the assistant, not generated as a document.' })
      }
      return generateDocument({ ...input, docType: input.docType })
    }
  )

  ipcMain.handle('settings:hintAnthropic', () => hint('anthropic'))
  ipcMain.handle('settings:hintOpenAI', () => hint('openai'))

  ipcMain.handle('settings:saveAnthropicKey', (_e, plaintext: string) => {
    try {
      setSecret('anthropic', plaintext)
      invalidateAnthropicClient()
      return { ok: true, ...hint('anthropic') }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  ipcMain.handle('settings:saveOpenAIKey', (_e, plaintext: string) => {
    try {
      setSecret('openai', plaintext)
      // No client cache to invalidate — Whisper calls construct the
      // fetch directly per request, so the next call picks up the new
      // key automatically.
      //
      // A key arriving (or changing) is when the workspace becomes embeddable,
      // or embeddable under a different model, so sweep now rather than at the
      // next 5-minute tick. The sweep embeds through the Background AI tasks
      // gate: with the switch off, this key is not used for it and only a local
      // model is asked. Fire-and-forget: the save must not wait on it.
      kickEmbeddingSweep()
      return { ok: true, ...hint('openai') }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  ipcMain.handle('settings:clearAnthropicKey', () => {
    try {
      clearSecret('anthropic')
      invalidateAnthropicClient()
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  ipcMain.handle('settings:clearOpenAIKey', () => {
    try {
      clearSecret('openai')
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  // Tenor (GIF search) key — same encrypted-store pattern.
  ipcMain.handle('settings:hintTenor', () => hint('tenor'))
  ipcMain.handle('settings:saveTenorKey', (_e, plaintext: string) => {
    try {
      setSecret('tenor', plaintext)
      return { ok: true, ...hint('tenor') }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle('settings:clearTenorKey', () => {
    try {
      clearSecret('tenor')
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  // PlexiDesign provider keys: Pexels (stock photos) and remove.bg (background
  // removal). Same hint/save/clear pattern as the others.
  ipcMain.handle('settings:hintPexels', () => hint('pexels'))
  ipcMain.handle('settings:savePexelsKey', (_e, plaintext: string) => {
    try {
      setSecret('pexels', plaintext)
      return { ok: true, ...hint('pexels') }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle('settings:clearPexelsKey', () => {
    try {
      clearSecret('pexels')
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle('settings:hintRemoveBg', () => hint('removebg'))
  ipcMain.handle('settings:saveRemoveBgKey', (_e, plaintext: string) => {
    try {
      setSecret('removebg', plaintext)
      return { ok: true, ...hint('removebg') }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })
  ipcMain.handle('settings:clearRemoveBgKey', () => {
    try {
      clearSecret('removebg')
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  // GIF search runs in main so the Tenor key never reaches the renderer.
  ipcMain.handle('gif:search', (_e, query: string) => searchGifs(typeof query === 'string' ? query : ''))

  // Privacy switches the main process enforces (privacyPrefs.ts): automatic
  // update checks and Background AI tasks. Only booleans are accepted.
  ipcMain.handle('privacy:getPrefs', () => getPrivacyPrefs())
  ipcMain.handle('privacy:setPrefs', (_e, patch: Record<string, unknown>) => {
    const clean: Partial<PrivacyPrefs> = {}
    if (patch && typeof patch === 'object') {
      if (typeof patch.autoUpdateChecks === 'boolean') clean.autoUpdateChecks = patch.autoUpdateChecks
      if (typeof patch.backgroundAi === 'boolean') clean.backgroundAi = patch.backgroundAi
      if (typeof patch.learnFromDocuments === 'boolean') clean.learnFromDocuments = patch.learnFromDocuments
    }
    const wasOn = getPrivacyPrefs().backgroundAi
    const next = setPrivacyPrefs(clean)
    // Background AI tasks just turned ON: the cloud embedder (if a key is saved)
    // is now allowed, so vectors from a local-only model may be stale and the
    // un-indexed backlog can finally move. Sweep now, not at the next tick.
    if (!wasOn && next.backgroundAi) kickEmbeddingSweep()
    return next
  })

  // Icons for links and connected apps, from the linked site itself and cached
  // in userData (siteIcons.ts). `network` false = cache only, for sites the
  // person did not choose (web search results).
  ipcMain.handle('siteIcon:get', (_e, url: string, network: boolean) =>
    typeof url === 'string' && url.length < 4096 ? getSiteIcon(url, network !== false) : null
  )

  // Multi-device workspace sync. The renderer drives the network (it has the
  // signal URL + token); these expose the local-DB half: what to push, what to
  // mark pushed, applying pulled rows, and the pull cursor.
  ipcMain.handle('workspace:pending', () => collectPending())
  // F010 (Attention S2): floor local sync_rev to the server's after a 409
  // conflict-apply so baseRev advances even when the apply no-opped.
  ipcMain.handle('workspace:advanceBaseRev', (_e, itemType: string, id: string, rev: number) =>
    advanceBaseRev(itemType, id, rev)
  )
  ipcMain.handle('workspace:markPushed', (_e, itemType: 'node' | 'widget' | 'timeblock' | 'document' | 'table' | 'row' | 'file', id: string, rev: number) => {
    // P1 diagnostics, widget-only trail: paired with "[sync-409]" this tells
    // a live churn loop apart from a permanent-conflict loop at a glance.
    // eslint-disable-next-line no-console
    if (itemType === 'widget') console.log(`[sync-mark] pushed widget/${id} @ rev ${rev}`)
    return markPushed(itemType, id, rev)
  })
  ipcMain.handle('workspace:applyRemote', (_e, items: RemoteItem[]) =>
    applyRemote(Array.isArray(items) ? items : [])
  )
  ipcMain.handle('workspace:getCursor', () => getSyncCursor())
  ipcMain.handle('workspace:setCursor', (_e, n: number) => setSyncCursor(typeof n === 'number' ? n : 0))

  // Org-shared workspace sync — cross-member time blocks (first slice). Separate
  // handlers from the personal ones so the two scopes can never be confused. The
  // renderer supplies the active org id; the server independently re-checks the
  // membership from the x-plexi-org header, so this id only ever narrows scope.
  ipcMain.handle('workspace:pendingOrg', (_e, orgId: string) => collectPendingOrg(String(orgId || '')))
  ipcMain.handle('workspace:applyRemoteOrg', (_e, items: RemoteItem[], orgId: string) =>
    applyRemoteOrg(Array.isArray(items) ? items : [], String(orgId || ''))
  )
  ipcMain.handle('workspace:getCursorOrg', (_e, orgId: string) => getSyncCursorOrg(String(orgId || '')))
  ipcMain.handle('workspace:setCursorOrg', (_e, orgId: string, n: number) =>
    setSyncCursorOrg(String(orgId || ''), typeof n === 'number' ? n : 0)
  )

  // Per-desk shared sync (desks shared with named individuals via ACL). Separate
  // handlers again so the shared scope is never confused with personal/org. The
  // apply path resolves the local "Shared with me" container itself, so a
  // materialized desk always anchors correctly regardless of the active org.
  ipcMain.handle('workspace:pendingShared', () => collectPendingShared())
  ipcMain.handle('workspace:applyRemoteShared', (_e, items: RemoteItem[], ownerHandles?: Record<string, string>) =>
    applyRemoteShared(Array.isArray(items) ? items : [], {
      sharedContainerId: ensureSharedContainer(),
      ownerHandles: ownerHandles && typeof ownerHandles === 'object' ? ownerHandles : undefined
    })
  )
  ipcMain.handle('workspace:getCursorShared', () => getSyncCursorShared())
  ipcMain.handle('workspace:setCursorShared', (_e, n: number) =>
    setSyncCursorShared(typeof n === 'number' ? n : 0)
  )
  ipcMain.handle('workspace:stampSharedDesk', (_e, rootId: string) => stampSharedDesk(String(rootId || '')))
  ipcMain.handle('workspace:adoptSharedDesk', (_e, rootId: string) => adoptSharedDesk(String(rootId || '')))
  ipcMain.handle('workspace:pruneSharedDesk', (_e, rootId: string) => pruneSharedDesk(String(rootId || '')))
  ipcMain.handle('workspace:localSharedRoots', () => listLocalSharedRoots())

  // Cross-member Drive file bytes. A file's metadata syncs over the org loop
  // above; these move the actual bytes. The renderer reads a local file's bytes to
  // upload, checks whether a pulled file's bytes are already on disk, and lands
  // downloaded bytes under the canonical id+ext path.
  ipcMain.handle('workspace:fileBytesForPush', (_e, id: string) => readFileBytesForSync(String(id || '')))
  ipcMain.handle('workspace:hasLocalFileBytes', (_e, id: string) => hasFileBytes(String(id || '')))
  ipcMain.handle('workspace:filesMissingBytes', (_e, limit?: number) =>
    filesMissingBytes(typeof limit === 'number' ? limit : 8)
  )
  ipcMain.handle('workspace:writeSyncedFileBytes', (_e, id: string, bytes: Uint8Array) =>
    writeSyncedFileBytes(String(id || ''), bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
  )

  // Validate the stored key by sending a 1-token "ping" prompt. Costs
  // roughly $0.0001 on Haiku — small enough that a "Test" button click is
  // basically free, and it confirms the key, the model, and the network
  // path all work end-to-end (vs. just checking a list endpoint).
  ipcMain.handle('settings:testAnthropicKey', async () => {
    const key = resolveAnthropicKey()
    if (!key) return { ok: false, error: 'No key set.' }
    try {
      const client = getModelClient(key)
      // An explicit "Test key" click sends one fixed word and no content, so it
      // is allowed even while AI runs locally (the egress guard needs the grant).
      const response = await withCloudGrant({ reason: 'key-test' }, () =>
        client.messages.create({
          model: MODEL_HAIKU,
          max_tokens: 1,
          messages: [{ role: 'user', content: 'hi' }]
        })
      )
      if ((response.stop_reason as string) === 'refusal') {
        return { ok: false, error: 'Claude declined this request. Try rephrasing or breaking it into smaller steps.' }
      }
      if ((response.stop_reason as string) === 'model_context_window_exceeded') {
        return { ok: false, error: contextWindowError(0) }
      }
      return { ok: true, model: response.model }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      // Strip the SDK's verbose response body so the renderer can show a
      // single-line error rather than a wall of JSON.
      const short = msg.length > 240 ? msg.slice(0, 240) + '…' : msg
      return { ok: false, error: short }
    }
  })

  // Validate the OpenAI key by hitting /v1/models (free — no token cost,
  // confirms the key + network + scope all line up before the user runs
  // into it via the Whisper transcription flow). Mirrors the Anthropic
  // test pattern.
  ipcMain.handle('settings:testOpenAIKey', async () => {
    const key = resolveOpenAIKey()
    if (!key) return { ok: false, error: 'No key set.' }
    try {
      // A key test lists models and sends no content, so it is allowed while AI
      // runs on this device (the egress guard needs the grant).
      const res = await withCloudGrant({ reason: 'key-test' }, () =>
        fetch('https://api.openai.com/v1/models', {
          headers: { authorization: `Bearer ${key}` }
        })
      )
      if (!res.ok) {
        const txt = await res.text().catch(() => '')
        const short = txt.length > 240 ? txt.slice(0, 240) + '…' : txt
        return { ok: false, error: `${res.status} ${res.statusText}${short ? ' · ' + short : ''}` }
      }
      const body = (await res.json()) as { data?: Array<{ id: string }> }
      const hasWhisper = (body.data ?? []).some((m) => m.id.startsWith('whisper'))
      return {
        ok: true,
        model: hasWhisper ? 'whisper available' : 'no whisper model in account'
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const short = msg.length > 240 ? msg.slice(0, 240) + '…' : msg
      return { ok: false, error: short }
    }
  })
}
