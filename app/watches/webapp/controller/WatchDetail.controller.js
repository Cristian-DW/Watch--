sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "sap/ui/model/json/JSONModel",
  "sap/ui/core/Fragment",
  "watch/watches/model/formatter"
], function (Controller, MessageBox, MessageToast, JSONModel, Fragment, formatter) {
  "use strict";

  return Controller.extend("watch.watches.controller.WatchDetail", {

    onInit: function () {
      this.getView().setModel(new JSONModel({
        priceHistory: { title: "", source: "", items: [] }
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

    onDuplicate: function () {
      var that = this;
      var oContext = this.getView().getBindingContext();
      var sId = oContext.getProperty("ID");
      var oModel = this.getOwnerComponent().getModel();

      fetch(oModel.getServiceUrl() + "Watches(" + sId + ")/WatchService.duplicate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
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

    onShowPriceHistory: function (oEvent) {
      var that = this;
      var oView = this.getView();
      var oCtx = oEvent.getSource().getBindingContext();
      var sOfferId = oCtx.getProperty("ID");
      var sTitle = oCtx.getProperty("title") || "";
      var sSource = oCtx.getProperty("source") || "";
      var sCurrency = oCtx.getProperty("currency") || "COP";
      var oModel = this.getOwnerComponent().getModel();
      var oDetailUi = oView.getModel("detailUi");

      oDetailUi.setProperty("/priceHistory", { title: sTitle, source: sSource, items: [] });

      if (!this._pPriceHistoryDialog) {
        this._pPriceHistoryDialog = Fragment.load({
          id: oView.getId(),
          name: "watch.watches.view.PriceHistoryDialog",
          controller: this
        }).then(function (oDialog) {
          oView.addDependent(oDialog);
          return oDialog;
        });
      }

      fetch(oModel.getServiceUrl() + "Offers(" + sOfferId + ")/history?$orderby=capturedAt asc", {
        headers: { Accept: "application/json" }
      })
        .then(function (r) {
          if (!r.ok) {
            throw new Error("HTTP " + r.status);
          }
          return r.json();
        })
        .then(function (oData) {
          var aRows = (oData && oData.value) || [];
          var aItems = [];
          var nPrev = null;

          aRows.forEach(function (oSnap) {
            var nPrice = Number(oSnap.price);
            var sDeltaText = that._t("priceChangeInitial");
            var sDeltaState = "None";

            if (nPrev !== null && nPrev > 0) {
              var nPct = Math.round(((nPrice - nPrev) / nPrev) * 100);
              if (nPrice < nPrev) {
                sDeltaText = nPct + "%";
                sDeltaState = "Success";
              } else if (nPrice > nPrev) {
                sDeltaText = "+" + nPct + "%";
                sDeltaState = "Error";
              } else {
                sDeltaText = "0%";
              }
            }
            nPrev = nPrice;

            aItems.push({
              capturedAtFormatted: oSnap.capturedAt ? new Date(oSnap.capturedAt).toLocaleString("es-CO") : "—",
              priceFormatted: formatter.formatMoney(nPrice, sCurrency),
              deltaText: sDeltaText,
              deltaState: sDeltaState
            });
          });

          aItems.reverse();
          oDetailUi.setProperty("/priceHistory/items", aItems);
          return that._pPriceHistoryDialog;
        })
        .then(function (oDialog) {
          oDialog.open();
        })
        .catch(function (oError) {
          MessageBox.error(that._t("errPriceHistory", [oError.message]));
        });
    },

    onClosePriceHistory: function () {
      if (this._pPriceHistoryDialog) {
        this._pPriceHistoryDialog.then(function (oDialog) {
          oDialog.close();
        });
      }
    },

    onMarkWatchNotificationsRead: function () {
      var that = this;
      var oContext = this.getView().getBindingContext();
      var sId = oContext.getProperty("ID");
      var oModel = this.getOwnerComponent().getModel();

      fetch(oModel.getServiceUrl() + "markAllNotificationsRead", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ watchId: sId })
      })
        .then(function () {
          oContext.refresh();
          MessageToast.show(that._t("msgNotificationsRead"));
        })
        .catch(function () {});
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
