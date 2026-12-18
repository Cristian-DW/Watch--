sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "sap/m/Dialog",
  "sap/m/Button",
  "sap/m/Input",
  "sap/m/Label",
  "sap/m/Text",
  "sap/m/VBox",
  "sap/ui/model/json/JSONModel",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/core/Fragment",
  "watch/watches/model/api",
  "watch/watches/model/formatter"
], function (
  Controller,
  MessageBox,
  MessageToast,
  Dialog,
  Button,
  Input,
  Label,
  Text,
  VBox,
  JSONModel,
  Filter,
  FilterOperator,
  Fragment,
  api,
  formatter
) {
  "use strict";

  return Controller.extend("watch.watches.controller.WatchDetail", {

    onInit: function () {
      this.getView().setModel(new JSONModel({
        selectedJob: null,
        showDuplicates: false,
        duplicateCount: 0,
        duplicateCountLabel: "",
        resumes: [],
        selectedResumeId: "",
        resumeAnalysisJob: null,
        resumeAnalysis: null,
        analysisLoading: false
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
      var oUiModel = this.getView().getModel("detailUi");
      oUiModel.setProperty("/showDuplicates", false);
      oUiModel.setProperty("/duplicateCount", 0);
      oUiModel.setProperty("/duplicateCountLabel", "");

      this.getView().bindElement({ path: "/Watches(" + sId + ")" });
      this._applyJobsFilter(false);
      this._loadDuplicateCount(sId);
    },

    _loadDuplicateCount: function (sWatchId) {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      if (!sWatchId || !oModel) {
        return;
      }
      var sFilter = "watch_ID eq " + sWatchId
        + " and isDuplicateOf_ID ne null"
        + " and linkStatus ne 'EXPIRED'"
        + " and linkStatus ne 'INVALID_LINK'";
      api.request(oModel, "JobPostings/$count?$filter=" + encodeURIComponent(sFilter), {
        method: "GET",
        headers: { Accept: "text/plain" }
      })
        .then(function (r) { return r.ok ? r.text() : "0"; })
        .then(function (sCount) {
          var iCount = parseInt(sCount, 10) || 0;
          var oUiModel = that.getView().getModel("detailUi");
          oUiModel.setProperty("/duplicateCount", iCount);
          oUiModel.setProperty("/duplicateCountLabel", iCount > 0 ? that._t("badgeDuplicateCount", [iCount]) : "");
        })
        .catch(function () {});
    },

    _applyJobsFilter: function (bShowDuplicates) {
      var oTable = this.byId("jobsTable");
      if (!oTable) {
        return;
      }
      var oBinding = oTable.getBinding("items");
      if (!oBinding) {
        return;
      }
      var aFilters = [
        new Filter("linkStatus", FilterOperator.NE, "EXPIRED"),
        new Filter("linkStatus", FilterOperator.NE, "INVALID_LINK")
      ];
      if (!bShowDuplicates) {
        aFilters.push(new Filter("isDuplicateOf_ID", FilterOperator.EQ, null));
      }
      oBinding.filter(aFilters);
    },

    onToggleShowDuplicates: function (oEvent) {
      var bSelected = Boolean(oEvent.getParameter("selected"));
      this.getView().getModel("detailUi").setProperty("/showDuplicates", bSelected);
      this._applyJobsFilter(bSelected);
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
          that._loadDuplicateCount(sId);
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
      var oJob = Object.assign({}, oCtx.getObject());
      oJob.skillsList = formatter.parseSkillsList(oJob.extractedSkillsJson);
      oJob.explanation = formatter.parseScoreExplanation(oJob.scoreExplanationJson);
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

    onRankingModeChange: function (oEvent) {
      var sMode = oEvent.getParameter("selectedItem").getKey();
      this._executeRerank(sMode);
    },

    onRerankNow: function () {
      var oContext = this.getView().getBindingContext();
      var sMode = (oContext && oContext.getProperty("rankingMode")) || "HYBRID";
      this._executeRerank(sMode);
    },

    _executeRerank: function (sMode) {
      var that = this;
      var oContext = this.getView().getBindingContext();
      if (!oContext) {
        return;
      }
      var sId = oContext.getProperty("ID");
      var oModel = this.getOwnerComponent().getModel();

      api.request(oModel, "Watches(" + sId + ")/WatchService.rerank", {
        method: "POST",
        body: JSON.stringify({ rankingMode: sMode })
      })
        .then(function (r) {
          if (!r.ok) {
            throw new Error("HTTP " + r.status);
          }
          return r.json();
        })
        .then(function (oRes) {
          oContext.refresh();
          var oTable = that.byId("jobsTable");
          if (oTable && oTable.getBinding("items")) {
            oTable.getBinding("items").refresh();
          }
          MessageToast.show(that._t("msgReranked", [that._t("rankingMode." + oRes.rankingMode), oRes.rerankedCount || 0]));
        })
        .catch(function (oError) {
          MessageBox.error(that._t("errRerank", [oError.message]));
        });
    },

    onOpenResumeAnalysis: function (oEvent) {
      var oCtx = oEvent.getSource().getBindingContext();
      if (!oCtx) {
        return;
      }
      this._openResumeAnalysisModal(oCtx.getObject());
    },

    onOpenResumeAnalysisFromPreview: function () {
      var oJob = this.getView().getModel("detailUi").getProperty("/selectedJob");
      if (!oJob || !oJob.ID) {
        return;
      }
      this.onCloseJobPreview();
      this._openResumeAnalysisModal(oJob);
    },

    _openResumeAnalysisModal: function (oJob) {
      var that = this;
      var oView = this.getView();
      var oUi = oView.getModel("detailUi");
      oUi.setProperty("/resumeAnalysisJob", oJob);
      oUi.setProperty("/resumeAnalysis", null);
      oUi.setProperty("/analysisLoading", false);

      this._loadUserResumesForDialog()
        .then(function () {
          if (!that._pResumeAnalysisDialog) {
            that._pResumeAnalysisDialog = Fragment.load({
              id: oView.getId(),
              name: "watch.watches.view.ResumeAnalysisDialog",
              controller: that
            }).then(function (oDialog) {
              oView.addDependent(oDialog);
              return oDialog;
            });
          }
          return that._pResumeAnalysisDialog;
        })
        .then(function (oDialog) {
          oDialog.open();
        });
    },

    _loadUserResumesForDialog: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      return fetch(oModel.getServiceUrl() + "myResumes()", { headers: { Accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : { resumes: [] }; })
        .then(function (oPayload) {
          var aResumes = (oPayload && oPayload.resumes) || [];
          var oPrimary = aResumes.find(function (r) { return r.isPrimary; }) || aResumes[0];
          var oUi = that.getView().getModel("detailUi");
          oUi.setProperty("/resumes", aResumes);
          oUi.setProperty("/selectedResumeId", oPrimary ? oPrimary.ID : "");
        })
        .catch(function () {});
    },

    onRunResumeAnalysis: function () {
      var that = this;
      var oView = this.getView();
      var oUi = oView.getModel("detailUi");
      var oJob = oUi.getProperty("/resumeAnalysisJob");
      var sResumeId = oUi.getProperty("/selectedResumeId");
      var oModel = this.getOwnerComponent().getModel();

      if (!oJob || !oJob.ID) {
        return;
      }
      oUi.setProperty("/analysisLoading", true);
      api.request(oModel, "analyzeResumeForJob", {
        method: "POST",
        body: JSON.stringify({
          resumeId: sResumeId || null,
          jobPostingId: oJob.ID
        })
      })
        .then(function (r) {
          if (!r.ok) {
            return r.json().catch(function () { return null; }).then(function (oErr) {
              throw new Error((oErr && oErr.error && oErr.error.message) || ("HTTP " + r.status));
            });
          }
          return r.json();
        })
        .then(function (oResult) {
          oUi.setProperty("/resumeAnalysis", oResult);
          oUi.setProperty("/analysisLoading", false);
        })
        .catch(function (oError) {
          oUi.setProperty("/analysisLoading", false);
          MessageBox.error(that._t("errResumeAnalysis", [oError.message]));
        });
    },

    onGenerateResumeInAnalysis: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      api.request(oModel, "generateResumeFromProfile", {
        method: "POST",
        body: "{}"
      })
        .then(function (r) {
          if (!r.ok) {
            return r.json().catch(function () { return null; }).then(function (oErr) {
              throw new Error((oErr && oErr.error && oErr.error.message) || ("HTTP " + r.status));
            });
          }
          return r.json();
        })
        .then(function (oRes) {
          MessageToast.show(that._t("msgResumeGenerated", [oRes.qualityScore || 0]));
          return that._loadUserResumesForDialog();
        })
        .then(function () {
          that.onRunResumeAnalysis();
        })
        .catch(function (oError) {
          MessageBox.error(oError.message);
        });
    },

    onNavToProfileFromAnalysis: function () {
      this.onCloseResumeAnalysis();
      this.getOwnerComponent().getRouter().navTo("ProfileResume");
    },

    onCloseResumeAnalysis: function () {
      if (this._pResumeAnalysisDialog) {
        this._pResumeAnalysisDialog.then(function (oDialog) {
          oDialog.close();
        });
      }
    },

    onPracticeInterviewForJob: function (oEvent) {
      var oCtx = oEvent.getSource().getBindingContext();
      var oJob = oCtx && oCtx.getObject();
      if (!oJob || !oJob.ID) {
        return;
      }
      this.getOwnerComponent().getRouter().navTo("InterviewSimulatorForJob", {
        jobPostingId: oJob.ID
      });
    },

    onPracticeInterviewFromPreview: function () {
      var oJob = this.getView().getModel("detailUi").getProperty("/selectedJob");
      if (!oJob || !oJob.ID) {
        return;
      }
      this.onCloseJobPreview();
      this.getOwnerComponent().getRouter().navTo("InterviewSimulatorForJob", {
        jobPostingId: oJob.ID
      });
    },

    onPracticeInterviewFromAnalysis: function () {
      var oJob = this.getView().getModel("detailUi").getProperty("/resumeAnalysisJob");
      if (!oJob || !oJob.ID) {
        return;
      }
      this.onCloseResumeAnalysis();
      this.getOwnerComponent().getRouter().navTo("InterviewSimulatorForJob", {
        jobPostingId: oJob.ID
      });
    },

    onReportJobClosed: function (oEvent) {
      var oCtx = oEvent.getSource().getBindingContext();
      if (!oCtx) {
        return;
      }
      this._openReportClosedDialog(oCtx.getObject(), false);
    },

    onReportSelectedJobClosed: function () {
      var oJob = this.getView().getModel("detailUi").getProperty("/selectedJob");
      if (!oJob || !oJob.ID) {
        return;
      }
      this._openReportClosedDialog(oJob, true);
    },

    _openReportClosedDialog: function (oJob, bFromPreviewDialog) {
      var that = this;
      var oReasonInput = new Input({
        width: "100%",
        placeholder: this._t("placeholderReportReason")
      });

      var oDialog = new Dialog({
        title: this._t("dialogReportClosedTitle"),
        type: "Message",
        state: "Warning",
        content: [
          new VBox({
            items: [
              new Text({ text: this._t("confirmReportClosed", [oJob.title]) }),
              new Label({ text: this._t("labelReportReason"), labelFor: oReasonInput }).addStyleClass("sapUiSmallMarginTop"),
              oReasonInput
            ]
          }).addStyleClass("sapUiSmallMargin")
        ],
        beginButton: new Button({
          text: this._t("btnConfirmReportClosed"),
          type: "Reject",
          press: function () {
            var sReason = oReasonInput.getValue().trim();
            oDialog.setBusy(true);
            that._executeReportClosed(oJob.ID, sReason)
              .then(function () {
                oDialog.close();
                if (bFromPreviewDialog) {
                  that.onCloseJobPreview();
                }
              })
              .catch(function (oError) {
                oDialog.setBusy(false);
                MessageBox.error(that._t("errReportClosed", [oError.message]));
              });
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

    _executeReportClosed: function (sJobId, sReason) {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oViewContext = this.getView().getBindingContext();
      var sWatchId = oViewContext && oViewContext.getProperty("ID");

      return api.request(oModel, "JobPostings(" + sJobId + ")/WatchService.reportClosed", {
        method: "POST",
        body: JSON.stringify({ reason: sReason || null })
      })
        .then(function (r) {
          if (!r.ok) {
            throw new Error("HTTP " + r.status);
          }
          return r.json();
        })
        .then(function () {
          if (oViewContext) {
            oViewContext.refresh();
          }
          var oTable = that.byId("jobsTable");
          if (oTable && oTable.getBinding("items")) {
            oTable.getBinding("items").refresh();
          }
          if (sWatchId) {
            that._loadDuplicateCount(sWatchId);
          }
          MessageToast.show(that._t("msgJobReportedClosed"));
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
