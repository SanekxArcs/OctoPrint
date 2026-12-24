"""Single-screen dashboard that replaces OctoPrint's default interface.

Serves a prebuilt single-page app at "/". It only talks to OctoPrint's public
REST API and push socket. The stock interface stays available at "/?ui=classic".
"""

import json
import os

import flask

import octoprint.plugin
from octoprint.access.permissions import Permissions
from octoprint.settings import settings


# AssetPlugin is what makes OctoPrint serve the static folder.
class DashboardPlugin(octoprint.plugin.UiPlugin, octoprint.plugin.AssetPlugin):
    def _index_path(self):
        return os.path.join(self._basefolder, "static", "app", "index.html")

    def will_handle_ui(self, request):
        if request.args.get("ui") == "classic":
            return False
        # The setup wizard only exists in the stock interface.
        if settings().getBoolean(["server", "firstRun"]):
            return False
        # Without a build, fall back to the stock interface instead of a blank page.
        return os.path.isfile(self._index_path())

    def on_ui_render(self, now, request, render_kwargs):
        with open(self._index_path(), encoding="utf-8") as fh:
            html = fh.read()

        # The build uses relative URLs, so it works behind any reverse proxy prefix.
        app_url = flask.url_for(
            "plugin.dashboard.static", filename="app/", _external=False
        )
        html = html.replace('"./', f'"{app_url}')
        base = json.dumps(request.script_root).replace("<", "\\u003c")
        html = html.replace(
            "<head>", f"<head><script>window.__OCTOPRINT_BASE__={base}</script>", 1
        )

        response = flask.make_response(html)
        response.headers["Cache-Control"] = "no-store"
        return response

    def get_ui_permissions(self):
        return [Permissions.STATUS, Permissions.SETTINGS_READ]

    def get_ui_custom_tracked_files(self):
        return [self._index_path()]

    def get_ui_preemptive_caching_enabled(self):
        return False


__plugin_name__ = "Dashboard"
__plugin_description__ = "Files, 3D preview, temperatures and controls on one screen."
__plugin_license__ = "AGPLv3"
__plugin_pythoncompat__ = ">=3.9,<4"
__plugin_implementation__ = DashboardPlugin()
