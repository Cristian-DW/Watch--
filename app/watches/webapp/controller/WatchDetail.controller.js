sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "sap/m/MessageToast"
], function (Controller, MessageBox, MessageToast) {
  "use strict";

  return Controller.extend("watch.watches.controller.WatchDetail", {

    onInit: function () {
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

    onOpenUrl: function () {
      var sUrl = this.getView().getBindingContext().getProperty("url");
      if (sUrl) {
        window.open(sUrl, "_blank", "noopener");
      }
    },

    onCheckNow: function () {
      var that = this;
      var oContext = this.getView().getBindingContext();
      var sId = oContext.getProperty("ID");
      var oModel = this.getOwnerComponent().getModel();

      MessageToast.show(this._t("msgCheckStarted"));
      fetch(oModel.getServiceUrl() + "Watches(" + sId + ")/WatchService.checkNow", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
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
