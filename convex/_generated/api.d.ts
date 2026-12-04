/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as ai_boardContext from "../ai/boardContext.js";
import type * as ai_brief from "../ai/brief.js";
import type * as ai_briefAsk from "../ai/briefAsk.js";
import type * as ai_core from "../ai/core.js";
import type * as ai_handIn from "../ai/handIn.js";
import type * as ai_imageBytes from "../ai/imageBytes.js";
import type * as ai_imageSearch from "../ai/imageSearch.js";
import type * as ai_madeVideo from "../ai/madeVideo.js";
import type * as ai_mock from "../ai/mock.js";
import type * as ai_models from "../ai/models.js";
import type * as ai_packet from "../ai/packet.js";
import type * as ai_passage from "../ai/passage.js";
import type * as ai_practice from "../ai/practice.js";
import type * as ai_publicHost from "../ai/publicHost.js";
import type * as ai_quiz from "../ai/quiz.js";
import type * as ai_reading from "../ai/reading.js";
import type * as ai_readingSearch from "../ai/readingSearch.js";
import type * as ai_routes from "../ai/routes.js";
import type * as ai_shownImages from "../ai/shownImages.js";
import type * as ai_store from "../ai/store.js";
import type * as ai_transcribe from "../ai/transcribe.js";
import type * as ai_videoAt from "../ai/videoAt.js";
import type * as auth from "../auth.js";
import type * as briefs from "../briefs.js";
import type * as builds from "../builds.js";
import type * as builds_node from "../builds_node.js";
import type * as captions from "../captions.js";
import type * as checkEval from "../checkEval.js";
import type * as checkWrite from "../checkWrite.js";
import type * as checks from "../checks.js";
import type * as clips from "../clips.js";
import type * as code from "../code.js";
import type * as crons from "../crons.js";
import type * as declines from "../declines.js";
import type * as docs from "../docs.js";
import type * as drawBench from "../drawBench.js";
import type * as drill from "../drill.js";
import type * as feedback from "../feedback.js";
import type * as files from "../files.js";
import type * as gatherRules from "../gatherRules.js";
import type * as gathered from "../gathered.js";
import type * as groups from "../groups.js";
import type * as http from "../http.js";
import type * as importer from "../importer.js";
import type * as lessonWrite from "../lessonWrite.js";
import type * as lessons from "../lessons.js";
import type * as lib from "../lib.js";
import type * as lineIdeas from "../lineIdeas.js";
import type * as localBrowser from "../localBrowser.js";
import type * as localConnectors from "../localConnectors.js";
import type * as localSessions from "../localSessions.js";
import type * as localSignIn from "../localSignIn.js";
import type * as madeTests from "../madeTests.js";
import type * as maps from "../maps.js";
import type * as memory_activity from "../memory/activity.js";
import type * as memory_budget from "../memory/budget.js";
import type * as memory_checks from "../memory/checks.js";
import type * as memory_context from "../memory/context.js";
import type * as memory_curator from "../memory/curator.js";
import type * as memory_edits from "../memory/edits.js";
import type * as memory_evidence from "../memory/evidence.js";
import type * as memory_extractor from "../memory/extractor.js";
import type * as memory_fields from "../memory/fields.js";
import type * as memory_figures from "../memory/figures.js";
import type * as memory_fixtureF from "../memory/fixtureF.js";
import type * as memory_grade from "../memory/grade.js";
import type * as memory_graph from "../memory/graph.js";
import type * as memory_graphView from "../memory/graphView.js";
import type * as memory_http from "../memory/http.js";
import type * as memory_ideaMark from "../memory/ideaMark.js";
import type * as memory_items from "../memory/items.js";
import type * as memory_lessons from "../memory/lessons.js";
import type * as memory_lineNodes from "../memory/lineNodes.js";
import type * as memory_llm from "../memory/llm.js";
import type * as memory_markdown from "../memory/markdown.js";
import type * as memory_mastery from "../memory/mastery.js";
import type * as memory_planned from "../memory/planned.js";
import type * as memory_review from "../memory/review.js";
import type * as memory_shadow from "../memory/shadow.js";
import type * as memory_sorter from "../memory/sorter.js";
import type * as memory_span from "../memory/span.js";
import type * as memory_sync from "../memory/sync.js";
import type * as messages from "../messages.js";
import type * as mocks from "../mocks.js";
import type * as modes from "../modes.js";
import type * as notes from "../notes.js";
import type * as offers from "../offers.js";
import type * as panels from "../panels.js";
import type * as paperText from "../paperText.js";
import type * as plans from "../plans.js";
import type * as practice from "../practice.js";
import type * as profiles from "../profiles.js";
import type * as subjects from "../subjects.js";
import type * as tasks from "../tasks.js";
import type * as tests from "../tests.js";
import type * as trial from "../trial.js";
import type * as whiteboards from "../whiteboards.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  "ai/boardContext": typeof ai_boardContext;
  "ai/brief": typeof ai_brief;
  "ai/briefAsk": typeof ai_briefAsk;
  "ai/core": typeof ai_core;
  "ai/handIn": typeof ai_handIn;
  "ai/imageBytes": typeof ai_imageBytes;
  "ai/imageSearch": typeof ai_imageSearch;
  "ai/madeVideo": typeof ai_madeVideo;
  "ai/mock": typeof ai_mock;
  "ai/models": typeof ai_models;
  "ai/packet": typeof ai_packet;
  "ai/passage": typeof ai_passage;
  "ai/practice": typeof ai_practice;
  "ai/publicHost": typeof ai_publicHost;
  "ai/quiz": typeof ai_quiz;
  "ai/reading": typeof ai_reading;
  "ai/readingSearch": typeof ai_readingSearch;
  "ai/routes": typeof ai_routes;
  "ai/shownImages": typeof ai_shownImages;
  "ai/store": typeof ai_store;
  "ai/transcribe": typeof ai_transcribe;
  "ai/videoAt": typeof ai_videoAt;
  auth: typeof auth;
  briefs: typeof briefs;
  builds: typeof builds;
  builds_node: typeof builds_node;
  captions: typeof captions;
  checkEval: typeof checkEval;
  checkWrite: typeof checkWrite;
  checks: typeof checks;
  clips: typeof clips;
  code: typeof code;
  crons: typeof crons;
  declines: typeof declines;
  docs: typeof docs;
  drawBench: typeof drawBench;
  drill: typeof drill;
  feedback: typeof feedback;
  files: typeof files;
  gatherRules: typeof gatherRules;
  gathered: typeof gathered;
  groups: typeof groups;
  http: typeof http;
  importer: typeof importer;
  lessonWrite: typeof lessonWrite;
  lessons: typeof lessons;
  lib: typeof lib;
  lineIdeas: typeof lineIdeas;
  localBrowser: typeof localBrowser;
  localConnectors: typeof localConnectors;
  localSessions: typeof localSessions;
  localSignIn: typeof localSignIn;
  madeTests: typeof madeTests;
  maps: typeof maps;
  "memory/activity": typeof memory_activity;
  "memory/budget": typeof memory_budget;
  "memory/checks": typeof memory_checks;
  "memory/context": typeof memory_context;
  "memory/curator": typeof memory_curator;
  "memory/edits": typeof memory_edits;
  "memory/evidence": typeof memory_evidence;
  "memory/extractor": typeof memory_extractor;
  "memory/fields": typeof memory_fields;
  "memory/figures": typeof memory_figures;
  "memory/fixtureF": typeof memory_fixtureF;
  "memory/grade": typeof memory_grade;
  "memory/graph": typeof memory_graph;
  "memory/graphView": typeof memory_graphView;
  "memory/http": typeof memory_http;
  "memory/ideaMark": typeof memory_ideaMark;
  "memory/items": typeof memory_items;
  "memory/lessons": typeof memory_lessons;
  "memory/lineNodes": typeof memory_lineNodes;
  "memory/llm": typeof memory_llm;
  "memory/markdown": typeof memory_markdown;
  "memory/mastery": typeof memory_mastery;
  "memory/planned": typeof memory_planned;
  "memory/review": typeof memory_review;
  "memory/shadow": typeof memory_shadow;
  "memory/sorter": typeof memory_sorter;
  "memory/span": typeof memory_span;
  "memory/sync": typeof memory_sync;
  messages: typeof messages;
  mocks: typeof mocks;
  modes: typeof modes;
  notes: typeof notes;
  offers: typeof offers;
  panels: typeof panels;
  paperText: typeof paperText;
  plans: typeof plans;
  practice: typeof practice;
  profiles: typeof profiles;
  subjects: typeof subjects;
  tasks: typeof tasks;
  tests: typeof tests;
  trial: typeof trial;
  whiteboards: typeof whiteboards;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
