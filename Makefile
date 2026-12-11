# Native installer plus a standalone PC setup host.
PYTHON := python3
LOADER ?= third_party/ps5-webkit-remote-loader
INSTALLER_COMMON := $(LOADER)/installer/common
include $(INSTALLER_COMMON)/common.mk
SDK := /opt/ps5-payload-sdk
CC := $(SDK)/bin/prospero-clang
STRIP := $(SDK)/bin/prospero-strip
TARGET := $(SDK)/target
CFLAGS := -Os -Wall -ffunction-sections -fdata-sections -Iinclude -I$(INSTALLER_COMMON) -I$(TARGET)/include
LDFLAGS := -Wl,--gc-sections
LIBS := $(TARGET)/lib/libmicrohttpd.a -L$(TARGET)/lib -lpthread \
        -lSceNetCtl -lSceUserService -lSceSystemService -lSceAppInstUtil
SRCS := src/main.c src/http_server.c $(INSTALLER_COMMON_SRCS)
ELF := ps5-linux-launcher-installer.elf

# One version per make invocation, including dirty-tree builds.
ifndef BUILD_VERSION
BUILD_VERSION := $(shell $(PYTHON) tools/gen_version.py --print)
endif
export BUILD_VERSION

ifndef BUILD_TITLE
BUILD_TITLE := $(shell $(PYTHON) tools/gen_version.py --title)
endif

# Modular autoloader page carrying autoloader.js (selection orchestrator),
# Wobkot Relapse, autoload.js, the Linux loader ELF(s), and elfldr.elf.
# All assets are cached individually via AppCache or served via HTTP.
ELFLDR_TAG ?= $(shell git -C third_party/ps5-elfldr describe --tags --always 2>/dev/null || echo v0.28-8e1af35)
ELFLDR_VIRTUAL := shared/elfldr-ps5-$(ELFLDR_TAG).elf
APP_PAGE := build/autoloader/index.html
HOST_PAGE := build/host/index.html
STAGE := frontend/dist
REGISTRY := include/file_registry.h include/file_registry.c
ICONS := assets/icon0.png assets/icon.ico
INSTALLER_LOGO := frontend/installer-page/logo.svg
HOST_PAYLOAD ?= $(ELF)
PAYLOAD_TAG ?= $(shell git -C third_party/ps5-unified-autoloader describe --tags --always 2>/dev/null || echo v0.1.8-eb06156)

# The Linux loaders are staged as ordinary page files. When the 12.xx loader is
# next to the default one, embed both; the orchestrator picks one from api.fw.
AUTOLOAD_PAYLOAD ?= $(if $(wildcard ps5-linux-loader.elf),ps5-linux-loader.elf,bin/ps5-linux-loader.elf)
AUTOLOAD_PAYLOAD_VIRTUAL ?= ps5-linux-loader.elf
AUTOLOAD_PAYLOAD_12XX ?= ps5-linux-loader.12xx.elf
AUTOLOAD_PAYLOAD_12XX_VIRTUAL ?= ps5-linux-loader-12xx.elf
PAYLOAD_NAMES := $(AUTOLOAD_PAYLOAD_VIRTUAL)
PAYLOAD_BINS := $(AUTOLOAD_PAYLOAD)
ifneq ($(wildcard $(AUTOLOAD_PAYLOAD_12XX)),)
PAYLOAD_NAMES += $(AUTOLOAD_PAYLOAD_12XX_VIRTUAL)
PAYLOAD_BINS += $(AUTOLOAD_PAYLOAD_12XX)
endif
HOST_PAYLOAD_VIRTUAL ?= $(if $(filter-out ps5-linux-launcher-installer.elf,$(notdir $(HOST_PAYLOAD))),$(notdir $(HOST_PAYLOAD)),ps5-linux-launcher-installer_v$(BUILD_VERSION).elf)

# Optional cache-repair hardware test builds; use make clean all when changing.
SIMULATE ?= 0
ifneq ($(SIMULATE),0)
CFLAGS += -DINSTALLER_SIMULATE_CACHE_CORRUPTION=$(SIMULATE)
endif

all: $(ELF)

version:
	$(PYTHON) tools/gen_version.py

print-version:
	@echo $(BUILD_VERSION)

test:
	$(PYTHON) tools/test_modular_build.py
	node tools/test_autoloader_payload.js
	node tools/test_autoload_payload.js
	node tools/test_installer.js
	node tools/test_offline_flow.js

# Run on Linux or in the SDK container; PS5 services are stubbed.
test-native:
	$(PYTHON) $(LOADER)/tools/installer_common_test.py

icons: $(ICONS) $(INSTALLER_LOGO)
assets/icon0.png: assets/icon.svg tools/gen_icons.py
	$(PYTHON) tools/gen_icons.py
assets/icon.ico: assets/icon0.png
	@test -f $@ || $(PYTHON) tools/gen_icons.py

$(INSTALLER_LOGO): assets/icon.svg
	cp $< $@

payload-deps:
	./tools/download_deps.sh

# Modular autoloader page directory carrying autoloader.js first, the Wobkot
# Relapse exploit second, and autoload.js/target ELF(s) last.
page: payload-deps
	@mkdir -p build/autoloader
	$(PYTHON) tools/build_modular_page.py \
	    --output-dir build/autoloader \
	    --loader-dir $(LOADER) \
	    --title "$(BUILD_TITLE)" \
	    --version $(BUILD_VERSION) \
	    --elfldr-name $(notdir $(ELFLDR_VIRTUAL)) \
	    --elfldr-bin build/deps/elfldr.elf \
	    $(foreach name,$(PAYLOAD_NAMES),--payload-name "$(name)") \
	    $(foreach bin,$(PAYLOAD_BINS),--payload-bin "$(bin)")

registry: version page $(INSTALLER_LOGO)
	rm -rf $(STAGE)
	@mkdir -p $(STAGE)/app/$(BUILD_VERSION)
	cp frontend/installer-page/index.html $(INSTALLER_LOGO) $(STAGE)/
	cp frontend/pointer/index.html $(STAGE)/app/index.html
	cp -R build/autoloader/. $(STAGE)/app/$(BUILD_VERSION)/
	@echo "$(BUILD_VERSION)" > $(STAGE)/VERSION
	$(PYTHON) tools/gen_file_registry.py $(STAGE) $(word 1,$(REGISTRY)) $(word 2,$(REGISTRY))

$(ELF): registry icons $(SRCS) $(wildcard include/*.h) $(INSTALLER_COMMON_HEADERS)
	$(CC) $(CFLAGS) $(LDFLAGS) -o $@ $(SRCS) include/file_registry.c $(LIBS)
	$(STRIP) $@

# The setup host embeds the modular autoloader page and the installer ELF for
# PC serving. The same Wobkot Relapse chain covers 3.00-13.60.
host: $(HOST_PAYLOAD) payload-deps assets/icon.ico
	@mkdir -p build/host
	$(PYTHON) tools/build_modular_page.py \
	    --output-dir build/host \
	    --loader-dir $(LOADER) \
	    --title "$(BUILD_TITLE)" \
	    --version $(BUILD_VERSION) \
	    --elfldr-name $(notdir $(ELFLDR_VIRTUAL)) \
	    --elfldr-bin build/deps/elfldr.elf \
	    --payload-name "$(HOST_PAYLOAD_VIRTUAL)" \
	    --payload-bin "$(HOST_PAYLOAD)"
	$(PYTHON) $(LOADER)/tools/build_host.py \
	    --dir build/host \
	    --version $(BUILD_VERSION) --name "PS5 LINUX LAUNCHER" --output ps5-linux-launcher-host.py

dev: page
	$(PYTHON) -m http.server 8123 --bind 127.0.0.1 --directory build/autoloader

clean:
	rm -rf $(STAGE) build/autoloader build/host
	rm -f $(ELF) $(REGISTRY) include/wkali_version.h ps5-linux-launcher-host.py

.PHONY: all version print-version test test-native icons payload-deps page registry host dev clean
