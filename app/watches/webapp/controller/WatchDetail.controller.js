sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "sap/ui/model/json/JSONModel",
  "sap/ui/core/Fragment",
  "watch/watches/model/api"
], function (Controller, MessageBox, MessageToast, JSONModel, Fragment, api) {
  "use strict";

  return Controller.extend("watch.watches.controller.WatchDetail", {

    onInit: function () {
      this.getView().setModel(new JSONModel({
        selectedJob: null
      }), "detailUi");

      this.getOwnerComponent().getRouter()
        .getRoute("WatchDetail")
        .attachPatternMatched(this._onRouteMatched, this);
    },

    _t: function (sKey, aArgs) {
      return this.getOwnerComponent().getModel("i18n").getResourceBundle().getText(sKey, aArgs);
    },

    _onRouteMatched: function (oEvent) {
      var sId = oEvent.getParameter("arguments").id;
      this.getView().bindElement({ path: "/Watches(" + sId + ")" });
    },

    onNavBack: function () {
      this.getOwnerComponent().getRouter().navTo("WatchList", {}, true);
    },

    onCheckNow: function () {
      var that = this;
      var oContext = this.getView().getBindingContext();
      var sId = oContext.getProperty("ID");
      var oModel = this.getOwnerComponent().getModel();

      MessageToast.show(this._t("msgCheckStarted"));
      api.request(oModel, "Watches(" + sId + ")/WatchService.checkNow", {
        method: "POST",
        body: "{}"
      })
        .then(function (r) { return r.json(); })
        .then(function (oRes) {
          oContext.refresh();
          MessageToast.show(that._t("msgCheckDone", [oRes.found || 0, oRes.newItems || 0, oRes.notified || 0]));
        })
        .catch(function (oError) {
          MessageBox.error(that._t("errCheckNow", [oError.message]));
        });
    },

    onDuplicate: function () {
      var that = this;
      var oContext = this.getView().getBindingContext();
      var sId = oContext.getProperty("ID");
      var oModel = this.getOwnerComponent().getModel();

      api.request(oModel, "Watches(" + sId + ")/WatchService.duplicate", {
        method: "POST",
        body: "{}"
      })
        .then(function (r) {
          if (!r.ok) {
            throw new Error("HTTP " + r.status);
          }
          return r.json();
        })
        .then(function (oCopy) {
          MessageToast.show(that._t("msgDuplicated", [oCopy.name]));
          that.getOwnerComponent().getRouter().navTo("WatchDetail", { id: oCopy.ID });
        })
        .catch(function (oError) {
          MessageBox.error(that._t("errDuplicate", [oError.message]));
        });
    },

    onMarkWatchNotificationsRead: function () {
      var that = this;
      var oContext = this.getView().getBindingContext();
      var sId = oContext.getProperty("ID");
      var oModel = this.getOwnerComponent().getModel();

      api.request(oModel, "markAllNotificationsRead", {
        method: "POST",
        body: JSON.stringify({ watchId: sId })
      })
        .then(function () {
          oContext.refresh();
          MessageToast.show(that._t("msgNotificationsRead"));
        })
        .catch(function () {});
    },

    onOpenJobPreview: function (oEvent) {
      var oView = this.getView();
      var oCtx = oEvent.getSource().getBindingContext();
      if (!oCtx) {
        return;
      }
      var oJob = oCtx.getObject();
      oView.getModel("detailUi").setProperty("/selectedJob", oJob);

      if (!this._pJobPreviewDialog) {
        this._pJobPreviewDialog = Fragment.load({
          id: oView.getId(),
          name: "watch.watches.view.JobPreviewDialog",
          controller: this
        }).then(function (oDialog) {
          oView.addDependent(oDialog);
          return oDialog;
        });
      }

      this._pJobPreviewDialog.then(function (oDialog) {
        oDialog.open();
      });
    },

    onOpenSelectedJobExternal: function () {
      var oJob = this.getView().getModel("detailUi").getProperty("/selectedJob");
      if (oJob && oJob.url) {
        window.open(oJob.url, "_blank", "noopener,noreferrer");
      }
    },

    onCloseJobPreview: function () {
      if (this._pJobPreviewDialog) {
        this._pJobPreviewDialog.then(function (oDialog) {
          oDialog.close();
        });
      }
    },

    onToggleJobSaved: function (oEvent) {
      var oCtx = oEvent.getSource().getBindingContext();
      var bNext = !oCtx.getProperty("isSaved");
      oCtx.setProperty("isSaved", bNext);
    },

    onJobStatusChange: function (oEvent) {
      var that = this;
      var sKey = oEvent.getParameter("selectedItem").getKey();
      var oCtx = oEvent.getSource().getBindingContext();
      oCtx.setProperty("applicationStatus", sKey).then(function () {
        MessageToast.show(that._t("msgAppStatusUpdated", [that._t("appStatus." + sKey)]));
      });
    },

    onToggleStatus: function () {
      var that = this;
      var oContext = this.getView().getBindingContext();
      var sNew = oContext.getProperty("status") === "ACTIVE" ? "PAUSED" : "ACTIVE";

      oContext.setProperty("status", sNew).then(function () {
        MessageToast.show(that._t(sNew === "PAUSED" ? "msgPaused" : "msgActivated"));
      }).catch(function (oError) {
        MessageBox.error(that._t("errToggle", [oError.message]));
      });
    },

    onDelete: function () {
      var that = this;
      var oContext = this.getView().getBindingContext();

      MessageBox.confirm(this._t("confirmDelete", [oContext.getProperty("name")]), {
        title: this._t("confirmDeleteTitle"),
        onClose: function (sAction) {
          if (sAction === MessageBox.Action.OK) {
            oContext.delete().then(function () {
              MessageToast.show(that._t("msgDeleted"));
              that.onNavBack();
            }).catch(function (oError) {
              MessageBox.error(that._t("errDelete", [oError.message]));
            });
          }
        }
      });
    }

  });
});
