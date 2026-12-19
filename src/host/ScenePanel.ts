/**
 * ScenePanel.ts
 * ---------------------------------------------------------------------------
 * WebviewViewProvider for the scene's Explorer-sidebar view.
 *
 * Responsibilities:
 *   - Provides the HTML shell (a full-viewport <canvas>)
 *   - Injects `window.__ASSETS_BASE_URI__` so each scene can build
 *     absolute webview URLs for its own assets
 *   - Reads the `vscode-scene.screen` setting and injects it into the
 *     webview via `window.__SCREEN_TYPE__`
 *   - Listens for setting changes and notifies the webview so the active
 *     scene switches live without reloading the view
 *   - Loads the compiled `panel.js` client script
 *   - Applies a Content-Security-Policy (CSP) so only scripts/styles with
 *     the generated nonce can run (defense-in-depth for untrusted HTML)
 *
 * IMPORTANT: This file must stay scene-agnostic. Do NOT add scene-specific
 * logic or asset URIs here — every scene manages its own assets via
 * `__ASSETS_BASE_URI__` + relative path.
 *
 * This file runs in the extension host (Node.js).
 * ---------------------------------------------------------------------------
 */

import * as vscode from "vscode";
import {
    SCREEN_SETTING,
    SCENE_TYPES,
    DEFAULT_SCENE_TYPE,
    isSceneType,
    ScreenType,
} from "../common/scenes";
import { getNonce } from "../common/nonce";

/**
 * Provides the webview view for the scene.
 */
export class SceneViewProvider implements vscode.WebviewViewProvider {
    /** Reference to the currently active webview view. */
    private _view?: vscode.WebviewView;

    /** Disposable for the settings-change listener. */
    private _settingsListener?: vscode.Disposable;

    /** Root URI of the extension directory. */
    private _extensionUri: vscode.Uri;

    /** Timestamp (ms) when this extension session started. */
    private readonly _sessionStartedAt: number = Date.now();

    constructor(extensionUri: vscode.Uri) {
        this._extensionUri = extensionUri;
    }

    /**
     * Called by VS Code when the webview view is created/restored.
     * Sets up webview permissions and injects the HTML shell.
     */
    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        _context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken,
    ) {
        this._view = webviewView;

        // Webview security & resource settings:
        // - enableScripts: the client script needs JS to run
        // - localResourceRoots: allow serving from `dist/` (bundle)
        //   and `assets/` (images used by scenes)
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this._extensionUri, "dist"),
                vscode.Uri.joinPath(this._extensionUri, "assets"),
            ],
        };

        // Listen for changes to the selected scene setting and push the new
        // value to the webview so it can switch scenes live. Clock language
        // changes reload the webview HTML so the new language takes effect.
        this._settingsListener = vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration('vscode-scene.screen')) {
                this._postSceneType();
            }
            if (e.affectsConfiguration('vscode-scene.clockLanguage') && this._view) {
                this._view.webview.html = this._getHtmlForWebview(this._view.webview);
            }
        });
        webviewView.onDidDispose(() => {
            this._settingsListener?.dispose();
            this._settingsListener = undefined;
        });

        // Inject the HTML shell.
        webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

        // Push the initial scene type (the latest setting value).
        this._postSceneType();
    }

    /** Cleans up the view when the webview is closed. */
    public dispose() {
        // Dispose of the settings-change listener (if still active).
        this._settingsListener?.dispose();
        this._settingsListener = undefined;

        // Drop the reference to the webview view so a disposed provider
        // can no longer post messages to a closed/cleaned-up view.
        this._view = undefined;
    }

    /**
     * Reads the `vscode-scene.screen` setting and posts the selected
     * scene type string to the webview.
     *
     * The client uses this value to create the active scene (initial) and
     * to switch scenes live when the setting changes.
     */
    private _postSceneType() {
        if (!this._view) {
            return;
        }

        const sceneType = this._getSceneType();

        void this._view.webview.postMessage({
            type: 'screenType',
            value: sceneType,
        });
    }

    /**
     * Reads and validates the `vscode-scene.screen` setting.
     *
     * @returns the selected scene type, or the default when missing/invalid
     */
    private _getSceneType(): ScreenType {
        const config = vscode.workspace.getConfiguration('vscode-scene');
        const sceneType = config.get<string>(SCREEN_SETTING, DEFAULT_SCENE_TYPE);
        return isSceneType(sceneType) ? sceneType : DEFAULT_SCENE_TYPE;
    }

    /**
     * Builds the HTML document for the webview.
     *
     * Contains:
     *   - A full-viewport <canvas id="canvas"> for the scenes
     *   - A Content-Security-Policy that only allows scripts/styles with
     *     the per-view nonce, plus images from the extension + `data:`
     *     URIs (Aquarium splits sprites via `canvas.toDataURL()`)
     *   - An inline script that sets `window.__ASSETS_BASE_URI__`
     *     to the webview URI of the extension's `assets/` folder
     *   - An inline script that sets `window.__SCREEN_TYPE__` to the
     *     user's selected scene type from the settings
     *   - A script tag loading the compiled `panel.js` bundle
     *
     * @param webview - the webview whose URIs are used in the HTML
     * @returns the complete HTML string
     */
    private _getHtmlForWebview(webview: vscode.Webview) {
        // Per-view nonce — only scripts/styles carrying this nonce are
        // allowed to run by the Content-Security-Policy below.
        const nonce = getNonce();

        // URI of the compiled client bundle.
        const scriptUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this._extensionUri, "dist", "panel.js"),
        );

        // URI of the assets folder — exposed to scenes as a global.
        const assetsUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this._extensionUri, "assets"),
        );

        // Current scene type from the user setting — exposed to the client
        // as a global so panel.ts can pick the right scene at startup.
        const safeType = this._getSceneType();

        // Clock language setting — exposed to the clock screen as a global.
        const clockLanguage = vscode.workspace
            .getConfiguration('vscode-scene')
            .get<string>('clockLanguage', 'en-US');
        const safeClockLanguage = JSON.stringify(String(clockLanguage)).replace(/</g, '\\u003c');

        // CSP:
        // - default-src 'none'                    → block everything not listed
        // - style-src  cspSource 'nonce-…'        → inline <style> + extension CSS
        // - img-src    cspSource data:            → PNG sprites + toDataURL() splits
        // - connect-src cspSource                 → lets DevTools load .js.map
        // - font-src   cspSource                  → future fonts from the extension
        // - script-src 'nonce-…'                  → only our inline scripts + panel.js
        return `<!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <meta http-equiv="Content-Security-Policy"
                  content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; img-src ${webview.cspSource} data:; connect-src ${webview.cspSource}; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
            <title>VS Code Scene</title>
            <style nonce="${nonce}">
                html, body {
                    margin: 0;
                    padding: 0;
                    overflow: hidden;
                    background: #000;
                    width: 100%;
                    height: 100%;
                }
                .container {
                    width: 100%;
                    height: 100%;
                }
                #canvas {
                    width: 100%;
                    height: 100%;
                    display: block;
                }
            </style>
        </head>
        <body>
            <div class="container">
                <canvas id="canvas"></canvas>
            </div>
            <!-- 1) Expose assets folder URI + selected scene type + clock language + session start -->
            <script nonce="${nonce}">
                window.__ASSETS_BASE_URI__ = "${assetsUri}";
                window.__SCREEN_TYPE__ = "${safeType}";
                window.__CLOCK_LANGUAGE__ = ${safeClockLanguage};
                window.__SESSION_STARTED_AT__ = ${this._sessionStartedAt};
            </script>
            <!-- 2) Load the client-side panel script -->
            <script nonce="${nonce}" src="${scriptUri}"></script>
        </body>
        </html>`;
    }
}
