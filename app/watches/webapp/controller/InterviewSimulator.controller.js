sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "sap/ui/model/json/JSONModel",
  "watch/watches/model/api"
], function (Controller, MessageBox, MessageToast, JSONModel, api) {
  "use strict";

  function parseJsonSafe(raw, fallback) {
    if (!raw) {
      return fallback;
    }
    if (typeof raw !== "string") {
      return raw;
    }
    try {
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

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

  return Controller.extend("watch.watches.controller.InterviewSimulator", {

    onInit: function () {
      this.getView().setModel(new JSONModel({
        form: {
          jobPostingId: "",
          targetRole: "",
          targetSector: "SOFTWARE_IT",
          seniority: "MID",
          interviewType: "MIXED",
          questionCount: "5"
        },
        jobOptions: [],
        availableJobs: [],
        sessions: [],
        activeSession: null,
        activeQuestionIndex: 0,
        activeQuestion: null,
        draftAnswer: "",
        lastPrivacyWarnings: [],
        progressPct: 0,
        progressText: "0 / 0",
        llmProvider: "none",
        disclaimer: "",
        starting: false,
        submitting: false,
        pendingJobPostingId: null
      }), "interviewUi");

      var oRouter = this.getOwnerComponent().getRouter();
      oRouter.getRoute("InterviewSimulator").attachPatternMatched(this._onRouteMatched, this);
      oRouter.getRoute("InterviewSimulatorForJob").attachPatternMatched(this._onRouteMatched, this);
    },

    _t: function (sKey, aArgs) {
      return this.getOwnerComponent().getModel("i18n").getResourceBundle().getText(sKey, aArgs);
    },

    _onRouteMatched: function (oEvent) {
      var oArgs = (oEvent && oEvent.getParameter("arguments")) || {};
      var sJobId = oArgs.jobPostingId || null;
      var oUi = this.getView().getModel("interviewUi");
      oUi.setProperty("/pendingJobPostingId", sJobId);
      this._loadOverview(sJobId);
    },

    onNavToMentor: function () {
      this.getOwnerComponent().getRouter().navTo("MentorDashboard");
    },

    onNavToJobs: function () {
      this.getOwnerComponent().getRouter().navTo("WatchList", {}, true);
    },

    onNavToProfile: function () {
      this.getOwnerComponent().getRouter().navTo("ProfileResume");
    },

    _loadOverview: function (sPreselectJobId) {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oUi = this.getView().getModel("interviewUi");

      return fetch(oModel.getServiceUrl() + "myInterviewSessions()", { headers: { Accept: "application/json" } })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oData) {
          var aJobs = (oData && oData.availableJobs) || [];
          var aJobOptions = [{ ID: "", label: that._t("interviewFreePracticeOption") }].concat(
            aJobs.map(function (j) {
              return {
                ID: j.ID,
                title: j.title,
                company: j.company,
                seniority: j.seniority,
                label: j.title + (j.company ? (" · " + j.company) : "")
              };
            })
          );

          oUi.setProperty("/availableJobs", aJobs);
          oUi.setProperty("/jobOptions", aJobOptions);
          oUi.setProperty("/sessions", (oData && oData.sessions) || []);
          oUi.setProperty("/llmProvider", (oData && oData.llmProvider) || "none");
          oUi.setProperty("/disclaimer", (oData && oData.disclaimer) || "");

          var oDefs = (oData && oData.profileDefaults) || {};
          if (sPreselectJobId) {
            var oFound = aJobs.find(function (j) { return j.ID === sPreselectJobId; });
            oUi.setProperty("/form/jobPostingId", oFound ? oFound.ID : "");
            if (oFound) {
              oUi.setProperty("/form/targetRole", oFound.title || oDefs.targetRole || "");
              oUi.setProperty("/form/seniority", oFound.seniority || oDefs.seniority || "MID");
            }
          } else if (!oUi.getProperty("/form/targetRole")) {
            oUi.setProperty("/form/targetRole", oDefs.targetRole || "");
            oUi.setProperty("/form/targetSector", oDefs.targetSector || "SOFTWARE_IT");
            oUi.setProperty("/form/seniority", oDefs.seniority || "MID");
          }

          if (oData && oData.activeSession) {
            that._setActiveSession(oData.activeSession);
          } else {
            that._setActiveSession(null);
          }
        })
        .catch(function (oErr) {
          MessageBox.error(that._t("errInterviewLoad", [oErr.message]));
        });
    },

    onSelectJobChange: function (oEvent) {
      var sKey = oEvent.getParameter("selectedItem").getKey();
      var oUi = this.getView().getModel("interviewUi");
      var aJobs = oUi.getProperty("/availableJobs") || [];
      var oJob = aJobs.find(function (j) { return j.ID === sKey; });
      if (oJob) {
        oUi.setProperty("/form/targetRole", oJob.title || "");
        if (oJob.seniority) {
          oUi.setProperty("/form/seniority", oJob.seniority);
        }
      }
    },

    _setActiveSession: function (oSession, iKeepQuestionIndex) {
      var oUi = this.getView().getModel("interviewUi");
      if (!oSession) {
        oUi.setProperty("/activeSession", null);
        oUi.setProperty("/activeQuestion", null);
        oUi.setProperty("/activeQuestionIndex", 0);
        oUi.setProperty("/draftAnswer", "");
        oUi.setProperty("/progressPct", 0);
        oUi.setProperty("/progressText", "0 / 0");
        return;
      }

      var aQuestions = (oSession.questions || []).slice().sort(function (a, b) {
        return (a.orderIndex || 0) - (b.orderIndex || 0);
      });
      var iTotal = aQuestions.length;
      var iAnswered = aQuestions.filter(function (q) { return Boolean(q.answeredAt); }).length;
      oSession.questions = aQuestions;
      oSession.totalQuestions = iTotal;
      oSession.answeredCount = iAnswered;

      oUi.setProperty("/activeSession", oSession);
      var iPct = iTotal > 0 ? Math.round((iAnswered / iTotal) * 100) : 0;
      oUi.setProperty("/progressPct", iPct);
      oUi.setProperty("/progressText", this._t("interviewProgressLabel", [iAnswered, iTotal]));

      var iIdx = typeof iKeepQuestionIndex === "number" ? iKeepQuestionIndex : -1;
      if (iIdx < 0 || iIdx >= iTotal) {
        var iFirstPending = aQuestions.findIndex(function (q) { return !q.answeredAt; });
        iIdx = iFirstPending >= 0 ? iFirstPending : 0;
      }
      this._selectQuestionByIndex(iIdx);
    },

    _selectQuestionByIndex: function (iIndex) {
      var oUi = this.getView().getModel("interviewUi");
      var oSession = oUi.getProperty("/activeSession");
      var aQuestions = (oSession && oSession.questions) || [];
      if (!aQuestions.length) {
        oUi.setProperty("/activeQuestion", null);
        oUi.setProperty("/activeQuestionIndex", 0);
        oUi.setProperty("/draftAnswer", "");
        return;
      }
      var iSafe = Math.max(0, Math.min(aQuestions.length - 1, iIndex));
      var oQ = aQuestions[iSafe];
      oUi.setProperty("/activeQuestionIndex", iSafe);
      oUi.setProperty("/activeQuestion", oQ);
      oUi.setProperty("/draftAnswer", oQ.userAnswer || "");
      oUi.setProperty("/lastPrivacyWarnings", []);
    },

    onQuestionItemPress: function (oEvent) {
      var oCtx = oEvent.getSource().getBindingContext("interviewUi");
      if (!oCtx) {
        return;
      }
      var oQ = oCtx.getObject();
      var aQuestions = this.getView().getModel("interviewUi").getProperty("/activeSession/questions") || [];
      var iIdx = aQuestions.findIndex(function (item) { return item.ID === oQ.ID; });
      if (iIdx >= 0) {
        this._selectQuestionByIndex(iIdx);
      }
    },

    onPrevQuestion: function () {
      var iIdx = this.getView().getModel("interviewUi").getProperty("/activeQuestionIndex") || 0;
      this._selectQuestionByIndex(iIdx - 1);
    },

    onNextQuestion: function () {
      var iIdx = this.getView().getModel("interviewUi").getProperty("/activeQuestionIndex") || 0;
      this._selectQuestionByIndex(iIdx + 1);
    },

    onStartInterview: function () {
      var that = this;
      var oUi = this.getView().getModel("interviewUi");
      var oForm = oUi.getProperty("/form");
      var sRole = (oForm.targetRole || "").trim();

      if (sRole.length < 2 && !oForm.jobPostingId) {
        MessageBox.warning(this._t("warnInterviewRoleRequired"));
        return;
      }

      var oModel = this.getOwnerComponent().getModel();
      oUi.setProperty("/starting", true);

      api.request(oModel, "startInterviewSession", {
        method: "POST",
        body: JSON.stringify({
          jobPostingId: oForm.jobPostingId || null,
          targetRole: sRole || null,
          targetSector: oForm.targetSector || "SOFTWARE_IT",
          seniority: oForm.seniority || "MID",
          interviewType: oForm.interviewType || "MIXED",
          questionCount: Number(oForm.questionCount) || 5
        })
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oSession) {
          oUi.setProperty("/starting", false);
          that._setActiveSession(oSession, 0);
          that._refreshHistoryOnly();
          MessageToast.show(that._t("msgInterviewStarted", [oSession.totalQuestions || 0]));
        })
        .catch(function (oErr) {
          oUi.setProperty("/starting", false);
          MessageBox.error(that._t("errInterviewStart", [oErr.message]));
        });
    },

    onSubmitAnswer: function () {
      var that = this;
      var oUi = this.getView().getModel("interviewUi");
      var oQ = oUi.getProperty("/activeQuestion");
      var sAnswer = (oUi.getProperty("/draftAnswer") || "").trim();
      var iCurrentIdx = oUi.getProperty("/activeQuestionIndex") || 0;

      if (!oQ || !oQ.ID) {
        return;
      }
      if (sAnswer.length < 3) {
        MessageBox.warning(this._t("warnInterviewAnswerRequired"));
        return;
      }

      var oModel = this.getOwnerComponent().getModel();
      oUi.setProperty("/submitting", true);

      api.request(oModel, "submitInterviewAnswer", {
        method: "POST",
        body: JSON.stringify({
          questionId: oQ.ID,
          userAnswer: sAnswer
        })
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oRes) {
          oUi.setProperty("/submitting", false);
          if (oRes && oRes.session) {
            that._setActiveSession(oRes.session, iCurrentIdx);
          }
          oUi.setProperty("/lastPrivacyWarnings", (oRes && oRes.privacyWarnings) || []);
          that._refreshHistoryOnly();
          var nScore = oRes && oRes.question && oRes.question.rubricScores
            ? oRes.question.rubricScores.overallScore
            : 0;
          MessageToast.show(that._t("msgInterviewAnswerScored", [nScore]));
        })
        .catch(function (oErr) {
          oUi.setProperty("/submitting", false);
          MessageBox.error(that._t("errInterviewSubmit", [oErr.message]));
        });
    },

    onCompleteSession: function () {
      var that = this;
      var oUi = this.getView().getModel("interviewUi");
      var oSession = oUi.getProperty("/activeSession");
      if (!oSession || !oSession.ID) {
        return;
      }
      var iIdx = oUi.getProperty("/activeQuestionIndex") || 0;
      var oModel = this.getOwnerComponent().getModel();

      api.request(oModel, "completeInterviewSession", {
        method: "POST",
        body: JSON.stringify({ sessionId: oSession.ID })
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oCompleted) {
          that._setActiveSession(oCompleted, iIdx);
          that._refreshHistoryOnly();
          MessageToast.show(that._t("msgInterviewCompleted", [oCompleted.overallScore || 0]));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onOpenHistorySession: function (oEvent) {
      var that = this;
      var oCtx = oEvent.getSource().getBindingContext("interviewUi");
      if (!oCtx) {
        return;
      }
      var oSummary = oCtx.getObject();
      var oModel = this.getOwnerComponent().getModel();
      var sUrl = oModel.getServiceUrl() + "InterviewSessions(" + oSummary.ID + ")?$expand=questions";

      fetch(sUrl, { headers: { Accept: "application/json" } })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oRaw) {
          var aQuestions = (oRaw.questions || []).map(function (q) {
            return {
              ID: q.ID,
              session_ID: q.session_ID,
              orderIndex: q.orderIndex || 1,
              competency: q.competency || "",
              questionText: q.questionText,
              expectedSignals: parseJsonSafe(q.expectedSignalsJson, []),
              userAnswer: q.userAnswer || "",
              answeredAt: q.answeredAt || null,
              rubricScores: parseJsonSafe(q.rubricScoresJson, null),
              feedbackText: q.feedbackText || "",
              improvementTips: parseJsonSafe(q.improvementTipsJson, []),
              sourceTrace: q.sourceTrace || ""
            };
          });
          var oHydrated = {
            ID: oRaw.ID,
            profile_ID: oRaw.profile_ID,
            jobPosting_ID: oRaw.jobPosting_ID || null,
            jobTitle: oSummary.jobTitle || null,
            jobCompany: oSummary.jobCompany || null,
            targetRole: oRaw.targetRole,
            seniority: oRaw.seniority,
            interviewType: oRaw.interviewType,
            status: oRaw.status,
            overallScore: oRaw.overallScore !== null && oRaw.overallScore !== undefined ? Number(oRaw.overallScore) : null,
            summaryFeedback: oRaw.summaryFeedback || null,
            aiMode: oRaw.aiMode || "RULES_LOCAL",
            sourceTrace: oRaw.sourceTrace || null,
            questions: aQuestions
          };
          that._setActiveSession(oHydrated);
          MessageToast.show(that._t("msgInterviewSessionLoaded", [oRaw.targetRole]));
        })
        .catch(function (oErr) {
          MessageBox.error(that._t("errInterviewLoad", [oErr.message]));
        });
    },

    onArchiveHistorySession: function (oEvent) {
      var that = this;
      var oCtx = oEvent.getSource().getBindingContext("interviewUi");
      if (!oCtx) {
        return;
      }
      var oSummary = oCtx.getObject();
      var oModel = this.getOwnerComponent().getModel();

      api.request(oModel, "archiveInterviewSession", {
        method: "POST",
        body: JSON.stringify({ sessionId: oSummary.ID })
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oArchived) {
          var oCurrent = that.getView().getModel("interviewUi").getProperty("/activeSession");
          if (oCurrent && oCurrent.ID === oArchived.ID) {
            that._setActiveSession(oArchived);
          }
          that._refreshHistoryOnly();
          MessageToast.show(that._t("msgInterviewArchived"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onDeleteHistorySession: function (oEvent) {
      var that = this;
      var oCtx = oEvent.getSource().getBindingContext("interviewUi");
      if (!oCtx) {
        return;
      }
      var oSummary = oCtx.getObject();
      var oModel = this.getOwnerComponent().getModel();

      MessageBox.confirm(this._t("confirmDeleteInterviewSession", [oSummary.targetRole]), {
        title: this._t("confirmDeleteTitle"),
        actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
        emphasizedAction: MessageBox.Action.CANCEL,
        onClose: function (sAction) {
          if (sAction !== MessageBox.Action.DELETE) {
            return;
          }
          api.request(oModel, "InterviewSessions(" + oSummary.ID + ")", {
            method: "DELETE"
          })
            .then(function (r) {
              if (!r.ok) { return parseError(r); }
              var oCurrent = that.getView().getModel("interviewUi").getProperty("/activeSession");
              if (oCurrent && oCurrent.ID === oSummary.ID) {
                that._setActiveSession(null);
              }
              that._refreshHistoryOnly();
              MessageToast.show(that._t("msgInterviewDeleted"));
            })
            .catch(function (oErr) {
              MessageBox.error(oErr.message);
            });
        }
      });
    },

    _refreshHistoryOnly: function () {
      var oUi = this.getView().getModel("interviewUi");
      var oModel = this.getOwnerComponent().getModel();
      fetch(oModel.getServiceUrl() + "myInterviewSessions()", { headers: { Accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (oData) {
          if (oData && Array.isArray(oData.sessions)) {
            oUi.setProperty("/sessions", oData.sessions);
          }
        })
        .catch(function () {});
    }

  });
});
