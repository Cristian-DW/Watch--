sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/Sorter",
  "sap/ui/model/json/JSONModel",
  "sap/ui/core/Fragment",
  "watch/watches/model/api"
], function (Controller, MessageBox, MessageToast, Filter, FilterOperator, Sorter, JSONModel, Fragment, api) {
  "use strict";

  return Controller.extend("watch.watches.controller.WatchList", {

    onInit: function () {
      this.getView().setModel(new JSONModel({
        statusFilter: "ALL",
        kpi: { total: 0, active: 0, paused: 0, triggered: 0 },
        insights: { unreadNotifications: 0, totalJobMatches: 0, appliedJobs: 0, savedJobs: 0 },
        notifications: [],
        starterPacks: [],
        suggestions: []
      }), "ui");
      this._refreshKpis();
      this._loadSuggestions("");
    },

    _t: function (sKey, aArgs) {
      return this.getOwnerComponent().getModel("i18n").getResourceBundle().getText(sKey, aArgs);
    },

    // ── KPIs ──────────────────────────────────────────

    _refreshKpis: function () {
      var oModel = this.getOwnerComponent().getModel();
      var oUi = this.getView().getModel("ui");
      var sUrl = oModel.getServiceUrl() + "Watches?$filter=type eq 'JOB'&$select=status";

      fetch(sUrl, { headers: { Accept: "application/json" } })
        .then(function (r) { return r.json(); })
        .then(function (oData) {
          var aItems = oData.value || [];
          var fnCount = function (s) {
            return aItems.filter(function (o) { return o.status === s; }).length;
          };
          oUi.setProperty("/kpi", {
            total: aItems.length,
            active: fnCount("ACTIVE"),
            paused: fnCount("PAUSED"),
            triggered: fnCount("TRIGGERED")
          });
        })
        .catch(function () { /* KPIs son informativos */ });

      fetch(oModel.getServiceUrl() + "insights()", { headers: { Accept: "application/json" } })
        .then(function (r) { return r.json(); })
        .then(function (oData) {
          if (oData) {
            oUi.setProperty("/insights", oData);
          }
        })
        .catch(function () { /* insights informativos */ });
    },

    // ── Centro de Notificaciones In-App ───────────────

    _loadNotifications: function () {
      var oModel = this.getOwnerComponent().getModel();
      var oUi = this.getView().getModel("ui");
      var sUrl = oModel.getServiceUrl() + "Notifications?$orderby=createdAt desc&$top=25";

      fetch(sUrl, { headers: { Accept: "application/json" } })
        .then(function (r) { return r.json(); })
        .then(function (oData) {
          oUi.setProperty("/notifications", (oData && oData.value) || []);
        })
        .catch(function () {});
    },

    onOpenNotifications: function (oEvent) {
      var oView = this.getView();
      var oButton = oEvent.getSource();
      this._loadNotifications();

      if (!this._pNotificationsPopover) {
        this._pNotificationsPopover = Fragment.load({
          id: oView.getId(),
          name: "watch.watches.view.NotificationsPopover",
          controller: this
        }).then(function (oPopover) {
          oView.addDependent(oPopover);
          return oPopover;
        });
      }

      this._pNotificationsPopover.then(function (oPopover) {
        oPopover.openBy(oButton);
      });
    },

    onMarkAllNotificationsRead: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oListBinding = this.getView().byId("watchesTable").getBinding("items");

      api.request(oModel, "markAllNotificationsRead", {
        method: "POST",
        body: "{}"
      })
        .then(function () {
          that._loadNotifications();
          that._refreshKpis();
          oListBinding.refresh();
          MessageToast.show(that._t("msgNotificationsRead"));
        })
        .catch(function () {});
    },

    onNotificationItemPress: function (oEvent) {
      var that = this;
      var oCtx = oEvent.getSource().getBindingContext("ui");
      if (!oCtx) {
        return;
      }
      var oNotif = oCtx.getObject();
      var oModel = this.getOwnerComponent().getModel();

      if (!oNotif.isRead) {
        api.request(oModel, "Notifications(" + oNotif.ID + ")", {
          method: "PATCH",
          body: JSON.stringify({ isRead: true })
        }).then(function () {
          that._loadNotifications();
          that._refreshKpis();
        });
      }

      if (oNotif.kind === "MENTOR_ACTION" || oNotif.kind === "PROFILE_GAP") {
        this.getOwnerComponent().getRouter().navTo("MentorDashboard");
      } else if (oNotif.watch_ID) {
        this.getOwnerComponent().getRouter().navTo("WatchDetail", { id: oNotif.watch_ID });
      } else if (oNotif.url) {
        window.open(oNotif.url, "_blank", "noopener");
      }
    },

    onKpiPress: function (oEvent) {
      var sStatus = oEvent.getSource().data("status");
      this.getView().getModel("ui").setProperty("/statusFilter", sStatus);
      this.onFilterChange();
    },

    // ── Autocompletado y Sugerencias ──────────────────

    _loadSuggestions: function (sTerm) {
      var oModel = this.getOwnerComponent().getModel();
      var oUi = this.getView().getModel("ui");
      var sCleanTerm = encodeURIComponent((sTerm || "").replace(/'/g, "''"));
      var sUrl = oModel.getServiceUrl() +
        "suggest(term='" + sCleanTerm + "',type='JOB',category='')";

      fetch(sUrl, { headers: { Accept: "application/json" } })
        .then(function (r) { return r.json(); })
        .then(function (oData) {
          oUi.setProperty("/suggestions", oData.value || []);
        })
        .catch(function () { /* fallback silencioso */ });
    },

    onWatchSuggest: function (oEvent) {
      var sValue = oEvent.getParameter("suggestValue") || "";
      this._loadSuggestions(sValue);
    },

    onSuggestionSelected: function (oEvent) {
      var oRow = oEvent.getParameter("selectedRow");
      if (!oRow) {
        return;
      }
      var oCtx = oRow.getBindingContext("ui");
      if (!oCtx) {
        return;
      }
      var oSug = oCtx.getObject();
      var oView = this.getView();

      oView.byId("inputName").setValue(oSug.title || "").setValueState("None");
      oView.byId("inputQuery").setValue(oSug.query || oSug.title || "");
      if (oSug.category) {
        oView.byId("selectCategory").setSelectedKey(oSug.category);
      }
      oView.byId("inputSubcategory").setValue(oSug.subcategory || "");
      oView.byId("inputLocation").setValue(oSug.location || "");

      MessageToast.show(this._t("msgSuggestionApplied", [oSug.title, oSug.subcategory || oSug.category]));
    },

    // ── Filtros y orden ───────────────────────────────

    onFilterChange: function () {
      var oView = this.getView();
      var oBinding = oView.byId("watchesTable").getBinding("items");
      var sStatus = oView.getModel("ui").getProperty("/statusFilter");
      var sCategory = oView.byId("selectCategoryFilter").getSelectedKey();
      var sFreq = oView.byId("selectFrequencyFilter").getSelectedKey();
      var sQuery = (oView.byId("searchField").getValue() || "").trim();
      var aSort = oView.byId("selectSort").getSelectedKey().split(":");
      var aFilters = [new Filter("type", FilterOperator.EQ, "JOB")];

      if (sStatus && sStatus !== "ALL") {
        aFilters.push(new Filter("status", FilterOperator.EQ, sStatus));
      }
      if (sCategory && sCategory !== "ALL") {
        aFilters.push(new Filter("category", FilterOperator.EQ, sCategory));
      }
      if (sFreq && sFreq !== "ALL") {
        aFilters.push(new Filter("frequency", FilterOperator.EQ, sFreq));
      }
      if (sQuery) {
        aFilters.push(new Filter({
          filters: [
            new Filter("name", FilterOperator.Contains, sQuery),
            new Filter("query", FilterOperator.Contains, sQuery),
            new Filter("subcategory", FilterOperator.Contains, sQuery),
            new Filter("location", FilterOperator.Contains, sQuery)
          ],
          and: false
        }));
      }

      oBinding.filter(aFilters);
      oBinding.sort(new Sorter(aSort[0], aSort[1] === "desc"));
    },

    // ── Navegación ────────────────────────────────────

    onNavToMentor: function () {
      this.getOwnerComponent().getRouter().navTo("MentorDashboard");
    },

    onNavToProfile: function () {
      this.getOwnerComponent().getRouter().navTo("ProfileResume");
    },

    onNavToInterviews: function () {
      this.getOwnerComponent().getRouter().navTo("InterviewSimulator");
    },

    onWatchPress: function (oEvent) {
      var oContext = oEvent.getSource().getBindingContext();
      this.getOwnerComponent().getRouter().navTo("WatchDetail", {
        id: oContext.getProperty("ID")
      });
    },

    // ── Ejecutar búsqueda inmediata (checkNow) ────────

    onCheckNowPress: function (oEvent) {
      var that = this;
      var oContext = oEvent.getSource().getBindingContext();
      var sId = oContext.getProperty("ID");
      var oModel = this.getOwnerComponent().getModel();
      var oListBinding = this.getView().byId("watchesTable").getBinding("items");

      MessageToast.show(this._t("msgCheckStarted"));
      api.request(oModel, "Watches(" + sId + ")/WatchService.checkNow", {
        method: "POST",
        body: "{}"
      })
        .then(function (r) { return r.json(); })
        .then(function (oRes) {
          oListBinding.refresh();
          that._refreshKpis();
          MessageToast.show(that._t("msgCheckDone", [oRes.found || 0, oRes.newItems || 0, oRes.notified || 0]));
        })
        .catch(function (oError) {
          MessageBox.error(that._t("errCheckNow", [oError.message]));
        });
    },

    onCheckAllPress: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oListBinding = this.getView().byId("watchesTable").getBinding("items");

      MessageToast.show(this._t("msgCheckAllStarted"));
      api.request(oModel, "checkAllNow", {
        method: "POST",
        body: "{}"
      })
        .then(function (r) {
          if (!r.ok) {
            throw new Error("HTTP " + r.status);
          }
          return r.json();
        })
        .then(function (oRes) {
          oListBinding.refresh();
          that._refreshKpis();
          MessageToast.show(that._t("msgCheckAllDone", [oRes.checked || 0, oRes.succeeded || 0, oRes.notified || 0]));
        })
        .catch(function (oError) {
          MessageBox.error(that._t("errCheckNow", [oError.message]));
        });
    },

    // ── Starter Packs & Exportación ───────────────────

    onOpenStarterPacks: function () {
      var oView = this.getView();
      var oModel = this.getOwnerComponent().getModel();
      var oUi = oView.getModel("ui");

      fetch(oModel.getServiceUrl() + "starterPacks()", { headers: { Accept: "application/json" } })
        .then(function (r) { return r.json(); })
        .then(function (oData) {
          var aJobPacks = ((oData && oData.value) || []).filter(function (oPack) {
            return oPack.kind === "JOB";
          });
          oUi.setProperty("/starterPacks", aJobPacks);
        })
        .catch(function () {});

      if (!this._pStarterPacksDialog) {
        this._pStarterPacksDialog = Fragment.load({
          id: oView.getId(),
          name: "watch.watches.view.StarterPacksDialog",
          controller: this
        }).then(function (oDialog) {
          oView.addDependent(oDialog);
          return oDialog;
        });
      }

      this._pStarterPacksDialog.then(function (oDialog) {
        oDialog.open();
      });
    },

    onInstallPackPress: function (oEvent) {
      var that = this;
      var oCtx = oEvent.getSource().getBindingContext("ui");
      if (!oCtx) {
        return;
      }
      var oPack = oCtx.getObject();
      var oModel = this.getOwnerComponent().getModel();
      var oListBinding = this.getView().byId("watchesTable").getBinding("items");

      api.request(oModel, "installPack", {
        method: "POST",
        body: JSON.stringify({ packId: oPack.id })
      })
        .then(function (r) {
          if (!r.ok) {
            throw new Error("HTTP " + r.status);
          }
          return r.json();
        })
        .then(function (oRes) {
          oListBinding.refresh();
          that._refreshKpis();
          MessageToast.show(that._t("msgPackInstalled", [oPack.title, oRes.created || 0, oRes.skipped || 0]));
        })
        .catch(function (oError) {
          MessageBox.error(that._t("errInstallPack", [oError.message]));
        });
    },

    onCloseStarterPacks: function () {
      if (this._pStarterPacksDialog) {
        this._pStarterPacksDialog.then(function (oDialog) {
          oDialog.close();
        });
      }
    },

    onExportWatchesPress: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();

      fetch(oModel.getServiceUrl() + "exportWatches()", { headers: { Accept: "application/json" } })
        .then(function (r) {
          if (!r.ok) {
            throw new Error("HTTP " + r.status);
          }
          return r.json();
        })
        .then(function (oData) {
          var aItems = ((oData && oData.value) || []).filter(function (oItem) {
            return oItem.type === "JOB";
          });
          var oBlob = new Blob([JSON.stringify(aItems, null, 2)], { type: "application/json" });
          var sUrl = URL.createObjectURL(oBlob);
          var oLink = document.createElement("a");
          oLink.href = sUrl;
          oLink.download = "watch-empleabilidad-backup.json";
          document.body.appendChild(oLink);
          oLink.click();
          document.body.removeChild(oLink);
          URL.revokeObjectURL(sUrl);
          MessageToast.show(that._t("msgExported", [aItems.length]));
        })
        .catch(function (oError) {
          MessageBox.error(that._t("errExport", [oError.message]));
        });
    },

    // ── Validación ────────────────────────────────────

    onNameLiveChange: function (oEvent) {
      var oInput = oEvent.getSource();
      this._validateName(oInput);
      var oQueryInput = this.getView().byId("inputQuery");
      if (oQueryInput && !oQueryInput.getValue().trim()) {
        oQueryInput.setPlaceholder(oInput.getValue().trim() || this._t("placeholderQuery"));
      }
    },

    _validateName: function (oInput) {
      var bOk = oInput.getValue().trim().length >= 2;
      oInput.setValueState(bOk ? "None" : "Error");
      oInput.setValueStateText(this._t("errNameRequired"));
      return bOk;
    },

    // ── Diálogo de edición ────────────────────────────

    onEditPress: function (oEvent) {
      this._openEditDialog(oEvent.getSource().getBindingContext());
    },

    _openEditDialog: function (oContext) {
      var oView = this.getView();
      this._oEditContext = oContext;

      if (!this._pEditDialog) {
        this._pEditDialog = Fragment.load({
          id: oView.getId(),
          name: "watch.watches.view.EditWatch",
          controller: this
        }).then(function (oDialog) {
          oView.addDependent(oDialog);
          return oDialog;
        });
      }

      this._pEditDialog.then(function (oDialog) {
        var oName = oView.byId("editInputName");
        oName.setValue(oContext.getProperty("name") || "").setValueState("None");
        oView.byId("editSelectCategory").setSelectedKey(oContext.getProperty("category") || "JOB_SOFTWARE_DEV");
        oView.byId("editInputSubcategory").setValue(oContext.getProperty("subcategory") || "");
        oView.byId("editInputQuery").setValue(oContext.getProperty("query") || "");
        oView.byId("editInputLocation").setValue(oContext.getProperty("location") || "");
        oView.byId("editInputNotifyEmail").setValue(oContext.getProperty("notifyEmail") || "");
        oView.byId("editSelectFrequency").setSelectedKey(oContext.getProperty("frequency"));
        oView.byId("editSelectStatus").setSelectedKey(oContext.getProperty("status"));
        oDialog.open();
      });
    },

    onEditSavePress: function () {
      var oView = this.getView();
      var oContext = this._oEditContext;
      var that = this;

      if (!this._validateName(oView.byId("editInputName"))) {
        return;
      }

      var mChanges = {
        name:        oView.byId("editInputName").getValue().trim(),
        type:        "JOB",
        category:    oView.byId("editSelectCategory").getSelectedKey(),
        subcategory: oView.byId("editInputSubcategory").getValue().trim() || null,
        query:       oView.byId("editInputQuery").getValue().trim() || oView.byId("editInputName").getValue().trim(),
        location:    oView.byId("editInputLocation").getValue().trim() || null,
        notifyEmail: oView.byId("editInputNotifyEmail").getValue().trim() || null,
        frequency:   oView.byId("editSelectFrequency").getSelectedKey(),
        status:      oView.byId("editSelectStatus").getSelectedKey()
      };

      var aPromises = Object.keys(mChanges).map(function (sKey) {
        if (oContext.getProperty(sKey) !== mChanges[sKey]) {
          return oContext.setProperty(sKey, mChanges[sKey]);
        }
        return Promise.resolve();
      });

      Promise.all(aPromises).then(function () {
        MessageToast.show(that._t("msgUpdated"));
        that._refreshKpis();
      }).catch(function (oError) {
        MessageBox.error(that._t("errUpdate", [oError.message]));
      });

      this._pEditDialog.then(function (oDialog) {
        oDialog.close();
      });
    },

    onEditCancelPress: function () {
      this._pEditDialog.then(function (oDialog) {
        oDialog.close();
      });
    },

    // ── Pausar / activar ──────────────────────────────

    onToggleStatus: function (oEvent) {
      var that = this;
      var oContext = oEvent.getSource().getBindingContext();
      var sNew = oContext.getProperty("status") === "ACTIVE" ? "PAUSED" : "ACTIVE";

      oContext.setProperty("status", sNew).then(function () {
        MessageToast.show(that._t(sNew === "PAUSED" ? "msgPaused" : "msgActivated"));
        that._refreshKpis();
      }).catch(function (oError) {
        MessageBox.error(that._t("errToggle", [oError.message]));
      });
    },

    // ── Diálogo de creación ───────────────────────────

    onCreateWatch: function () {
      var oView = this.getView();
      var that = this;

      if (!this._pCreateDialog) {
        this._pCreateDialog = Fragment.load({
          id: oView.getId(),
          name: "watch.watches.view.CreateWatch",
          controller: this
        }).then(function (oDialog) {
          oView.addDependent(oDialog);
          return oDialog;
        });
      }

      this._pCreateDialog.then(function (oDialog) {
        that._loadSuggestions("");
        oDialog.open();
      });
    },

    onDialogCreatePress: function () {
      var oView = this.getView();
      var that = this;

      if (!this._validateName(oView.byId("inputName"))) {
        return;
      }

      var sName        = oView.byId("inputName").getValue().trim();
      var sQuery       = oView.byId("inputQuery").getValue().trim() || sName;
      var oListBinding = oView.byId("watchesTable").getBinding("items");

      var oContext = oListBinding.create({
        name:        sName,
        url:         null,
        type:        "JOB",
        category:    oView.byId("selectCategory").getSelectedKey() || null,
        subcategory: oView.byId("inputSubcategory").getValue().trim() || null,
        query:       sQuery,
        location:    oView.byId("inputLocation").getValue().trim() || null,
        notifyEmail: oView.byId("inputNotifyEmail").getValue().trim() || null,
        frequency:   oView.byId("selectFrequency").getSelectedKey(),
        status:      "ACTIVE"
      });

      oContext.created().then(function () {
        oListBinding.refresh();
        MessageToast.show(that._t("msgCreated", [sName]));
        that._refreshKpis();
      }).catch(function (oError) {
        MessageBox.error(that._t("errCreate", [oError.message]));
      });

      this._resetCreateDialog();
      this._pCreateDialog.then(function (oDialog) {
        oDialog.close();
      });
    },

    onDialogCancelPress: function () {
      this._resetCreateDialog();
      this._pCreateDialog.then(function (oDialog) {
        oDialog.close();
      });
    },

    _resetCreateDialog: function () {
      var oView = this.getView();
      oView.byId("inputName").setValue("").setValueState("None");
      oView.byId("selectCategory").setSelectedKey("JOB_SOFTWARE_DEV");
      oView.byId("inputSubcategory").setValue("");
      oView.byId("inputQuery").setValue("");
      oView.byId("inputLocation").setValue("");
      oView.byId("inputNotifyEmail").setValue("");
      oView.byId("selectFrequency").setSelectedKey("DAILY");
    },

    // ── Eliminación ───────────────────────────────────

    onDeleteWatch: function (oEvent) {
      var that = this;
      var oContext = oEvent.getParameter("listItem").getBindingContext();
      var sName = oContext.getProperty("name");

      MessageBox.confirm(this._t("confirmDelete", [sName]), {
        title: this._t("confirmDeleteTitle"),
        onClose: function (sAction) {
          if (sAction === MessageBox.Action.OK) {
            oContext.delete().then(function () {
              MessageToast.show(that._t("msgDeleted"));
              that._refreshKpis();
            }).catch(function (oError) {
              MessageBox.error(that._t("errDelete", [oError.message]));
            });
          }
        }
      });
    }

  });
});
