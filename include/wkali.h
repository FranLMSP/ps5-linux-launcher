#pragma once

/* Base version of the PS5 Linux Launcher content. */
#define WKAL_VERSION "0.2.1"

/* Full build version */
#include "wkali_version.h"

/* Network Settings — keep this port distinct from upstream WebKit Autoloader
 * (18181) so the two installed apps have separate browser origins and cannot
 * share an AppCache or steal each other's deeplink. Must match the deeplink in
 * assets/param.json.template. */
#define WKALI_PORT 18182

/* Title ID of the installed homescreen app ("PS5 Linux Launcher") */
#define WKAL_TITLE_ID "WKAL00002"

/* Process identity */
#define WKALI_THREAD_NAME "ps5ll.elf"

/* Routes */
#define ROUTE_INDEX "/"
#define ROUTE_INDEX_HTML "/index.html"
#define ROUTE_CACHE_MANIFEST "/cache.appcache"
#define ROUTE_INSTALL "/install"
#define ROUTE_VERSION "/version"
#define ROUTE_CLEAR_WEBKIT_DATA "/clear-webkit-data"
#define ROUTE_EXIT "/exit"

/* Native platform helpers are owned by remote-loader. */
#include "installer_support.h"
