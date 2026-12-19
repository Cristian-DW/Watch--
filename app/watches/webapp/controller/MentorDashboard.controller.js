sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "sap/m/Dialog",
  "sap/m/Button",
  "sap/m/TextArea",
  "sap/m/Label",
  "sap/m/VBox",
  "sap/ui/model/json/JSONModel",
  "watch/watches/model/api"
], function (Controller, MessageBox, MessageToast, Dialog, Button, TextArea, Label, VBox, JSONModel, api) {
  "use strict";

  function parseError(oResponse) {
    return oResponse.json()
      .then(function (oErr) {
        var sMsg = (oErr && oErr.error && oErr.error.message) || ("HTTP " + oResponse.status);
        throw new Error(sMsg);
      })
      .catch(function (e) {
        if (e instanceof Error && e.message && e.message.indexOf("Unexpected token") !== 0) {
          throw e;
        }
        throw new Error("HTTP " + oResponse.status);
      });
  }

  return Controller.extend("watch.watches.controller.MentorDashboard", {

    onInit: function () {
      this.getView().setModel(new JSONModel({
        statusFilter: "ACTIVE",
        typeFilter: "ALL",
        refreshing: false,
        llmProvider: "none",
        disclaimer: "",
        progress: {
          profileCompletenessPct: 0,
          coldStartMode: "QUERY_ONLY",
          missingSections: [],
          resumeCount: 0,
          primaryResumeQualityScore: null,
          funnel: { totalActive: 0, newCount: 0, saved: 0, applied: 0, interview: 0, offer: 0, discarded: 0 },
          topMissingSkills: [],
          interviewStats: { totalSessions: 0, completedSessions: 0, inProgressSessions: 0, answeredQuestions: 0, avgOverallScore: null, strongestDimension: null, weakestDimension: null },
          mentorPlanStats: { total: 0, pending: 0, accepted: 0, completed: 0, dismissed: 0 }
        },
        recommendations: [],
        filteredRecommendations: []
      }), "mentorUi");

      this.getOwnerComponent().getRouter()
        .getRoute("MentorDashboard")
        .attachPatternMatched(this._onRouteMatched, this);
    },

    _t: function (sKey, aArgs) {
      return this.getOwnerComponent().getModel("i18n").getResourceBundle().getText(sKey, aArgs);
    },

    _onRouteMatched: function () {
      this._loadDashboard();
    },

    onNavToJobs: function () {
      this.getOwnerComponent().getRouter().navTo("WatchList", {}, true);
    },

    onNavToProfile: function () {
      this.getOwnerComponent().getRouter().navTo("ProfileResume");
    },

    onNavToInterviews: function () {
      this.getOwnerComponent().getRouter().navTo("InterviewSimulator");
    },

    _loadDashboard: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      return fetch(oModel.getServiceUrl() + "myMentorDashboard()", { headers: { Accept: "application/json" } })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oData) {
          that._applyDashboard(oData);
        })
        .catch(function (oErr) {
          MessageBox.error(that._t("errMentorLoad", [oErr.message]));
        });
    },

    _applyDashboard: function (oData) {
      var oUi = this.getView().getModel("mentorUi");
      if (oData && oData.progress) {
        oUi.setProperty("/progress", oData.progress);
      }
      if (oData && oData.llmProvider !== undefined) {
        oUi.setProperty("/llmProvider", oData.llmProvider || "none");
      }
      if (oData && oData.disclaimer) {
        oUi.setProperty("/disclaimer", oData.disclaimer);
      }
      oUi.setProperty("/recommendations", (oData && oData.recommendations) || []);
      this._applyFilters();
    },

    onFilterChange: function () {
      this._applyFilters();
    },

    _applyFilters: function () {
      var oUi = this.getView().getModel("mentorUi");
      var sStatus = oUi.getProperty("/statusFilter") || "ACTIVE";
      var sType = oUi.getProperty("/typeFilter") || "ALL";
      var aAll = oUi.getProperty("/recommendations") || [];

      var aFiltered = aAll.filter(function (rec) {
        if (sStatus === "ACTIVE") {
          if (rec.status !== "PENDING" && rec.status !== "ACCEPTED") {
            return false;
          }
        } else if (sStatus !== "ALL" && rec.status !== sStatus) {
          return false;
        }
        if (sType !== "ALL" && rec.actionType !== sType) {
          return false;
        }
        return true;
      });

      oUi.setProperty("/filteredRecommendations", aFiltered);
    },

    onRefreshPlan: function () {
      var that = this;
      var oUi = this.getView().getModel("mentorUi");
      var oModel = this.getOwnerComponent().getModel();
      oUi.setProperty("/refreshing", true);

      api.request(oModel, "refreshMentorPlan", {
        method: "POST",
        body: "{}"
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oRes) {
          oUi.setProperty("/refreshing", false);
          that._applyDashboard(oRes);
          MessageToast.show(that._t("msgMentorPlanRefreshed", [
            oRes.createdCount || 0,
            oRes.updatedCount || 0,
            oRes.resolvedCount || 0
          ]));
        })
        .catch(function (oErr) {
          oUi.setProperty("/refreshing", false);
          MessageBox.error(that._t("errMentorRefresh", [oErr.message]));
        });
    },

    _updateRecommendation: function (sId, oPayload, sSuccessKey) {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      return api.request(oModel, "updateRecommendation", {
        method: "POST",
        body: JSON.stringify({
          recommendationId: sId,
          status: oPayload.status,
          userNote: oPayload.userNote
        })
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function () {
          MessageToast.show(that._t(sSuccessKey));
          return that._loadDashboard();
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onAcceptRecommendation: function (oEvent) {
      var oRec = oEvent.getSource().getBindingContext("mentorUi").getObject();
      this._updateRecommendation(oRec.ID, { status: "ACCEPTED" }, "msgMentorStatusUpdated");
    },

    onCompleteRecommendation: function (oEvent) {
      var oRec = oEvent.getSource().getBindingContext("mentorUi").getObject();
      this._updateRecommendation(oRec.ID, { status: "COMPLETED" }, "msgMentorStatusUpdated");
    },

    onDismissRecommendation: function (oEvent) {
      var oRec = oEvent.getSource().getBindingContext("mentorUi").getObject();
      this._updateRecommendation(oRec.ID, { status: "DISMISSED" }, "msgMentorStatusUpdated");
    },

    onEditRecommendationNote: function (oEvent) {
      var that = this;
      var oRec = oEvent.getSource().getBindingContext("mentorUi").getObject();
      var oTextArea = new TextArea({
        value: oRec.userNote || "",
        rows: 4,
        width: "100%",
        placeholder: this._t("placeholderMentorNote")
      });

      var oDialog = new Dialog({
        title: this._t("dialogMentorNoteTitle"),
        contentWidth: "460px",
        content: [
          new VBox({
            items: [
              new Label({ text: oRec.title }),
              oTextArea
            ]
          }).addStyleClass("sapUiSmallMargin")
        ],
        beginButton: new Button({
          text: this._t("btnSave"),
          type: "Emphasized",
          press: function () {
            var sNote = oTextArea.getValue().trim();
            oDialog.close();
            that._updateRecommendation(oRec.ID, { userNote: sNote || null }, "msgMentorNoteSaved");
          }
        }),
        endButton: new Button({
          text: this._t("btnCancel"),
          press: function () {
            oDialog.close();
          }
        }),
        afterClose: function () {
          oDialog.destroy();
        }
      });

      this.getView().addDependent(oDialog);
      oDialog.open();
    },

    onDeleteRecommendation: function (oEvent) {
      var that = this;
      var oRec = oEvent.getSource().getBindingContext("mentorUi").getObject();
      var oModel = this.getOwnerComponent().getModel();

      MessageBox.confirm(this._t("confirmDeleteRecommendation", [oRec.title]), {
        title: this._t("confirmDeleteTitle"),
        actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
        emphasizedAction: MessageBox.Action.CANCEL,
        onClose: function (sAction) {
          if (sAction !== MessageBox.Action.DELETE) {
            return;
          }
          api.request(oModel, "CareerRecommendations(" + oRec.ID + ")", {
            method: "DELETE"
          })
            .then(function (r) {
              if (!r.ok) { return parseError(r); }
              MessageToast.show(that._t("msgMentorDeleted"));
              return that._loadDashboard();
            })
            .catch(function (oErr) {
              MessageBox.error(oErr.message);
            });
        }
      });
    },

    onGoToRecommendationAction: function (oEvent) {
      var oRec = oEvent.getSource().getBindingContext("mentorUi").getObject();
      var oTarget = (oRec && oRec.navigationTarget) || {};
      var oRouter = this.getOwnerComponent().getRouter();

      if (oTarget.route === "WatchDetail" && oTarget.watchId) {
        oRouter.navTo("WatchDetail", { id: oTarget.watchId });
      } else if (oTarget.route === "InterviewSimulatorForJob" && oTarget.jobPostingId) {
        oRouter.navTo("InterviewSimulatorForJob", { jobPostingId: oTarget.jobPostingId });
      } else if (oTarget.route === "InterviewSimulator") {
        oRouter.navTo("InterviewSimulator");
      } else {
        oRouter.navTo("ProfileResume");
      }
    }

  });
});
