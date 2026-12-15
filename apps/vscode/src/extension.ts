import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { SOURCES, watch } from './host/watch';

let panel: vscode.WebviewPanel | undefined;

/**
 * AIView inside the editor: the same interface as the desktop app, in a panel.
 * This side only follows the agents' own files and hands what it finds to the
 * panel, where the engine runs. Nothing is sent anywhere else.
 */
export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('aiview.open', () => {
      if (panel) return panel.reveal();
      const root = vscode.Uri.joinPath(context.extensionUri, 'dist', 'webview');
      panel = vscode.window.createWebviewPanel('aiview', 'AIView', vscode.ViewColumn.Beside, {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [root],
      });
      const view = panel.webview;
      const stops: (() => void)[] = [];
      // The panel says when it is listening, so nothing found before then is lost.
      view.onDidReceiveMessage((message: { type?: string; url?: unknown }) => {
        if (message?.type === 'open') {
          // Addresses come out of agent transcripts: only plain web links are opened.
          if (typeof message.url === 'string' && /^https?:\/\//.test(message.url))
            void vscode.env.openExternal(vscode.Uri.parse(message.url, true));
          return;
        }
        if (message?.type !== 'ready' || stops.length > 0) return;
        for (const connector of Object.keys(SOURCES))
          stops.push(watch(connector, (found) => void view.postMessage(found)));
      });
      panel.onDidDispose(() => {
        for (const stop of stops) stop();
        panel = undefined;
      });

      const nonce = randomBytes(16).toString('base64');
      const script = view.asWebviewUri(vscode.Uri.joinPath(root, 'webview.js'));
      const style = view.asWebviewUri(vscode.Uri.joinPath(root, 'webview.css'));
      view.html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.cspSource} 'unsafe-inline'; font-src ${view.cspSource}; img-src ${view.cspSource} data:; script-src 'nonce-${nonce}';" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" href="${style}" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" nonce="${nonce}" src="${script}"></script>
  </body>
</html>`;
    }),
  );
}

export function deactivate(): void {
  panel?.dispose();
}
