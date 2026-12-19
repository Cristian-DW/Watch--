sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageBox",
  "sap/m/MessageToast",
  "sap/ui/model/json/JSONModel",
  "sap/ui/core/Fragment",
  "watch/watches/model/api"
], function (Controller, MessageBox, MessageToast, JSONModel, Fragment, api) {
  "use strict";

  function parseJsonListToText(rawJson) {
    if (!rawJson) {
      return "";
    }
    try {
      var arr = JSON.parse(rawJson);
      if (Array.isArray(arr)) {
        return arr.join(", ");
      }
    } catch (e) { /* ignore */ }
    return "";
  }

  function textListToJson(sText) {
    var aItems = String(sText || "")
      .split(",")
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    return aItems.length ? JSON.stringify(aItems) : null;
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

  return Controller.extend("watch.watches.controller.ProfileResume", {

    onInit: function () {
      this.getView().setModel(new JSONModel({
        exists: false,
        profileId: null,
        disclaimer: "",
        missingSectionsText: "",
        completeness: {
          completenessPct: 0,
          coldStartMode: "QUERY_ONLY",
          missingSections: [],
          experienceCount: 0,
          educationCount: 0,
          skillCount: 0
        },
        form: {
          headline: "",
          summary: "",
          targetRoles: "",
          targetSector: "",
          seniority: "",
          preferredWorkMode: "ANY",
          preferredLocations: "",
          languagesText: "",
          certificationsText: ""
        },
        privacy: {
          accepted: false,
          privacyConsentAt: null,
          retentionDays: 180
        },
        skills: [],
        experiences: [],
        educations: [],
        resumes: [],
        recentAnalyses: [],
        resumePrivacyAlertCount: 0,
        skillDialog: { isEdit: false, ID: null, name: "", category: "TECHNICAL", level: "INTERMEDIATE", years: "" },
        expDialog: { isEdit: false, ID: null, roleTitle: "", organization: "", sector: "", startDate: "", endDate: "", isCurrent: false, responsibilities: "", achievements: "" },
        eduDialog: { isEdit: false, ID: null, institution: "", degree: "", fieldOfStudy: "", startYear: "", endYear: "" },
        resumeDialog: { isEdit: false, ID: null, title: "", sourceFormat: "PLAIN_TEXT", isPrimary: true, rawText: "" },
        importDialog: {
          inputMode: "FILE",
          fileName: "",
          mimeType: "",
          contentBase64: "",
          rawText: "",
          sourceFormat: "PLAIN_TEXT",
          parsed: false,
          parsing: false,
          applying: false,
          title: "",
          mergeMode: "MERGE",
          setAsPrimary: true,
          qualityScore: 0,
          profile: {},
          experiences: [],
          educations: [],
          skills: [],
          privacyWarnings: [],
          recommendations: [],
          disclaimer: ""
        },
        recDialog: { title: "", version: 1, qualityScore: 0, privacyWarnings: [], recommendations: [] }
      }), "profileUi");

      this.getOwnerComponent().getRouter()
        .getRoute("ProfileResume")
        .attachPatternMatched(this._onRouteMatched, this);
    },

    _t: function (sKey, aArgs) {
      return this.getOwnerComponent().getModel("i18n").getResourceBundle().getText(sKey, aArgs);
    },

    _onRouteMatched: function () {
      this._loadProfile();
      this._loadResumes();
    },

    onNavToMentor: function () {
      this.getOwnerComponent().getRouter().navTo("MentorDashboard");
    },

    onNavToJobs: function () {
      this.getOwnerComponent().getRouter().navTo("WatchList", {}, true);
    },

    onNavToInterviews: function () {
      this.getOwnerComponent().getRouter().navTo("InterviewSimulator");
    },

    _applyPayload: function (oPayload) {
      var oUi = this.getView().getModel("profileUi");
      var oProf = (oPayload && oPayload.profile) || {};
      var oComp = (oPayload && oPayload.completeness) || {
        completenessPct: 0,
        coldStartMode: "QUERY_ONLY",
        missingSections: []
      };
      var that = this;
      var aMissingLabels = (oComp.missingSections || []).map(function (sKey) {
        return that._t("missingSection." + sKey);
      });

      oUi.setProperty("/exists", Boolean(oPayload && oPayload.exists));
      oUi.setProperty("/profileId", oProf.ID || null);
      oUi.setProperty("/disclaimer", (oPayload && oPayload.disclaimer) || "");
      oUi.setProperty("/completeness", oComp);
      oUi.setProperty("/missingSectionsText", aMissingLabels.join(", "));
      oUi.setProperty("/form", {
        headline: oProf.headline || "",
        summary: oProf.summary || "",
        targetRoles: oProf.targetRoles || "",
        targetSector: oProf.targetSector || "",
        seniority: oProf.seniority || "",
        preferredWorkMode: oProf.preferredWorkMode || "ANY",
        preferredLocations: oProf.preferredLocations || "",
        languagesText: parseJsonListToText(oProf.languagesJson),
        certificationsText: parseJsonListToText(oProf.certificationsJson)
      });
      oUi.setProperty("/privacy", {
        accepted: Boolean(oProf.privacyConsentAt),
        privacyConsentAt: oProf.privacyConsentAt || null,
        retentionDays: oProf.retentionDays || 180
      });
      oUi.setProperty("/skills", (oPayload && oPayload.skills) || []);
      oUi.setProperty("/experiences", (oPayload && oPayload.experiences) || []);
      oUi.setProperty("/educations", (oPayload && oPayload.educations) || []);
    },

    _loadProfile: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      return fetch(oModel.getServiceUrl() + "myProfile()", { headers: { Accept: "application/json" } })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oPayload) {
          that._applyPayload(oPayload);
          return oPayload;
        })
        .catch(function (oErr) {
          MessageBox.error(that._t("errProfileLoad", [oErr.message]));
        });
    },

    _ensureProfileId: function () {
      var oUi = this.getView().getModel("profileUi");
      var sId = oUi.getProperty("/profileId");
      if (sId) {
        return Promise.resolve(sId);
      }
      var oModel = this.getOwnerComponent().getModel();
      var oForm = oUi.getProperty("/form");
      var that = this;
      return api.request(oModel, "initMyProfile", {
        method: "POST",
        body: JSON.stringify({
          headline: oForm.headline || null,
          targetRoles: oForm.targetRoles || null,
          preferredWorkMode: oForm.preferredWorkMode || "ANY"
        })
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oPayload) {
          that._applyPayload(oPayload);
          return oPayload && oPayload.profile && oPayload.profile.ID;
        });
    },

    onSaveProfilePress: function () {
      var that = this;
      var oUi = this.getView().getModel("profileUi");
      var oModel = this.getOwnerComponent().getModel();
      var oForm = oUi.getProperty("/form");
      var sProfileId = oUi.getProperty("/profileId");

      var oBody = {
        headline: oForm.headline || null,
        summary: oForm.summary || null,
        targetRoles: oForm.targetRoles || null,
        targetSector: oForm.targetSector || null,
        seniority: oForm.seniority || null,
        preferredWorkMode: oForm.preferredWorkMode || "ANY",
        preferredLocations: oForm.preferredLocations || null,
        languagesJson: textListToJson(oForm.languagesText),
        certificationsJson: textListToJson(oForm.certificationsText)
      };

      var pSave = sProfileId
        ? api.request(oModel, "CandidateProfiles(" + sProfileId + ")", {
          method: "PATCH",
          body: JSON.stringify(oBody)
        })
        : api.request(oModel, "CandidateProfiles", {
          method: "POST",
          body: JSON.stringify(oBody)
        });

      pSave
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function () {
          return that._loadProfile();
        })
        .then(function () {
          MessageToast.show(that._t("msgProfileSaved"));
        })
        .catch(function (oErr) {
          MessageBox.error(that._t("errProfileSave", [oErr.message]));
        });
    },

    // ── Habilidades (ProfileSkills) ──────────────────

    onOpenAddSkill: function () {
      this.getView().getModel("profileUi").setProperty("/skillDialog", {
        isEdit: false, ID: null, name: "", category: "TECHNICAL", level: "INTERMEDIATE", years: ""
      });
      this._openFragment("_pSkillDialog", "watch.watches.view.SkillDialog");
    },

    onOpenEditSkill: function (oEvent) {
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      this.getView().getModel("profileUi").setProperty("/skillDialog", {
        isEdit: true,
        ID: oRow.ID,
        name: oRow.name || "",
        category: oRow.category || "TECHNICAL",
        level: oRow.level || "INTERMEDIATE",
        years: (oRow.years !== null && oRow.years !== undefined) ? String(oRow.years) : ""
      });
      this._openFragment("_pSkillDialog", "watch.watches.view.SkillDialog");
    },

    onSaveSkillDialog: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oDlg = this.getView().getModel("profileUi").getProperty("/skillDialog");
      var sName = String(oDlg.name || "").trim();
      if (!sName) {
        MessageBox.error(this._t("errSkillNameRequired"));
        return;
      }

      this._ensureProfileId()
        .then(function (sProfileId) {
          var oPayload = {
            name: sName,
            category: oDlg.category || "TECHNICAL",
            level: oDlg.level || "INTERMEDIATE",
            years: oDlg.years !== "" && oDlg.years !== null ? Number(oDlg.years) : null
          };
          if (oDlg.isEdit && oDlg.ID) {
            return api.request(oModel, "ProfileSkills(" + oDlg.ID + ")", {
              method: "PATCH",
              body: JSON.stringify(oPayload)
            });
          }
          oPayload.profile_ID = sProfileId;
          return api.request(oModel, "ProfileSkills", {
            method: "POST",
            body: JSON.stringify(oPayload)
          });
        })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function () {
          that.onCloseSkillDialog();
          return that._loadProfile();
        })
        .then(function () {
          MessageToast.show(that._t("msgSkillSaved"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onCloseSkillDialog: function () {
      this._closeFragment("_pSkillDialog");
    },

    onDeleteSkill: function (oEvent) {
      var that = this;
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      var oModel = this.getOwnerComponent().getModel();
      api.request(oModel, "ProfileSkills(" + oRow.ID + ")", { method: "DELETE" })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return that._loadProfile();
        })
        .then(function () {
          MessageToast.show(that._t("msgRecordDeleted"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    // ── Experiencias (ProfileExperiences) ────────────

    onOpenAddExperience: function () {
      this.getView().getModel("profileUi").setProperty("/expDialog", {
        isEdit: false, ID: null, roleTitle: "", organization: "", sector: "", startDate: "", endDate: "", isCurrent: false, responsibilities: "", achievements: ""
      });
      this._openFragment("_pExpDialog", "watch.watches.view.ExperienceDialog");
    },

    onOpenEditExperience: function (oEvent) {
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      this.getView().getModel("profileUi").setProperty("/expDialog", {
        isEdit: true,
        ID: oRow.ID,
        roleTitle: oRow.roleTitle || "",
        organization: oRow.organization || "",
        sector: oRow.sector || "",
        startDate: oRow.startDate || "",
        endDate: oRow.endDate || "",
        isCurrent: Boolean(oRow.isCurrent),
        responsibilities: oRow.responsibilities || "",
        achievements: oRow.achievements || ""
      });
      this._openFragment("_pExpDialog", "watch.watches.view.ExperienceDialog");
    },

    onSaveExperienceDialog: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oDlg = this.getView().getModel("profileUi").getProperty("/expDialog");
      if (!String(oDlg.roleTitle || "").trim()) {
        MessageBox.error(this._t("errExpRoleRequired"));
        return;
      }

      this._ensureProfileId()
        .then(function (sProfileId) {
          var oPayload = {
            roleTitle: oDlg.roleTitle.trim(),
            organization: oDlg.organization ? oDlg.organization.trim() : null,
            sector: oDlg.sector ? oDlg.sector.trim() : null,
            startDate: oDlg.startDate || null,
            endDate: oDlg.isCurrent ? null : (oDlg.endDate || null),
            isCurrent: Boolean(oDlg.isCurrent),
            responsibilities: oDlg.responsibilities || null,
            achievements: oDlg.achievements || null
          };
          if (oDlg.isEdit && oDlg.ID) {
            return api.request(oModel, "ProfileExperiences(" + oDlg.ID + ")", {
              method: "PATCH",
              body: JSON.stringify(oPayload)
            });
          }
          oPayload.profile_ID = sProfileId;
          return api.request(oModel, "ProfileExperiences", {
            method: "POST",
            body: JSON.stringify(oPayload)
          });
        })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function () {
          that.onCloseExperienceDialog();
          return that._loadProfile();
        })
        .then(function () {
          MessageToast.show(that._t("msgExpSaved"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onCloseExperienceDialog: function () {
      this._closeFragment("_pExpDialog");
    },

    onDeleteExperience: function (oEvent) {
      var that = this;
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      var oModel = this.getOwnerComponent().getModel();
      api.request(oModel, "ProfileExperiences(" + oRow.ID + ")", { method: "DELETE" })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return that._loadProfile();
        })
        .then(function () {
          MessageToast.show(that._t("msgRecordDeleted"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    // ── Educación (ProfileEducations) ────────────────

    onOpenAddEducation: function () {
      this.getView().getModel("profileUi").setProperty("/eduDialog", {
        isEdit: false, ID: null, institution: "", degree: "", fieldOfStudy: "", startYear: "", endYear: ""
      });
      this._openFragment("_pEduDialog", "watch.watches.view.EducationDialog");
    },

    onOpenEditEducation: function (oEvent) {
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      this.getView().getModel("profileUi").setProperty("/eduDialog", {
        isEdit: true,
        ID: oRow.ID,
        institution: oRow.institution || "",
        degree: oRow.degree || "",
        fieldOfStudy: oRow.fieldOfStudy || "",
        startYear: oRow.startYear ? String(oRow.startYear) : "",
        endYear: oRow.endYear ? String(oRow.endYear) : ""
      });
      this._openFragment("_pEduDialog", "watch.watches.view.EducationDialog");
    },

    onSaveEducationDialog: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oDlg = this.getView().getModel("profileUi").getProperty("/eduDialog");
      if (!String(oDlg.institution || "").trim()) {
        MessageBox.error(this._t("errEduInstitutionRequired"));
        return;
      }

      this._ensureProfileId()
        .then(function (sProfileId) {
          var oPayload = {
            institution: oDlg.institution.trim(),
            degree: oDlg.degree ? oDlg.degree.trim() : null,
            fieldOfStudy: oDlg.fieldOfStudy ? oDlg.fieldOfStudy.trim() : null,
            startYear: oDlg.startYear ? Number(oDlg.startYear) : null,
            endYear: oDlg.endYear ? Number(oDlg.endYear) : null
          };
          if (oDlg.isEdit && oDlg.ID) {
            return api.request(oModel, "ProfileEducations(" + oDlg.ID + ")", {
              method: "PATCH",
              body: JSON.stringify(oPayload)
            });
          }
          oPayload.profile_ID = sProfileId;
          return api.request(oModel, "ProfileEducations", {
            method: "POST",
            body: JSON.stringify(oPayload)
          });
        })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function () {
          that.onCloseEducationDialog();
          return that._loadProfile();
        })
        .then(function () {
          MessageToast.show(that._t("msgEduSaved"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onCloseEducationDialog: function () {
      this._closeFragment("_pEduDialog");
    },

    onDeleteEducation: function (oEvent) {
      var that = this;
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      var oModel = this.getOwnerComponent().getModel();
      api.request(oModel, "ProfileEducations(" + oRow.ID + ")", { method: "DELETE" })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return that._loadProfile();
        })
        .then(function () {
          MessageToast.show(that._t("msgRecordDeleted"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    _loadResumes: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      return fetch(oModel.getServiceUrl() + "myResumes()", { headers: { Accept: "application/json" } })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oResPayload) {
          var oUi = that.getView().getModel("profileUi");
          var aResumes = (oResPayload && oResPayload.resumes) || [];
          var iWarnCount = aResumes.filter(function (r) {
            return (r.privacyWarnings || []).length > 0;
          }).length;
          oUi.setProperty("/resumes", aResumes);
          oUi.setProperty("/recentAnalyses", (oResPayload && oResPayload.recentAnalyses) || []);
          oUi.setProperty("/resumePrivacyAlertCount", iWarnCount);
        })
        .catch(function () {});
    },

    onOpenAddResume: function () {
      var aCurrent = this.getView().getModel("profileUi").getProperty("/resumes") || [];
      this.getView().getModel("profileUi").setProperty("/resumeDialog", {
        isEdit: false,
        ID: null,
        title: "",
        sourceFormat: "PLAIN_TEXT",
        isPrimary: aCurrent.length === 0,
        rawText: ""
      });
      this._openFragment("_pResumeDialog", "watch.watches.view.ResumeDialog");
    },

    onOpenEditResume: function (oEvent) {
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      this.getView().getModel("profileUi").setProperty("/resumeDialog", {
        isEdit: true,
        ID: oRow.ID,
        title: oRow.title || "",
        sourceFormat: oRow.sourceFormat || "PLAIN_TEXT",
        isPrimary: Boolean(oRow.isPrimary),
        rawText: oRow.rawText || ""
      });
      this._openFragment("_pResumeDialog", "watch.watches.view.ResumeDialog");
    },

    onSaveResumeDialog: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oDlg = this.getView().getModel("profileUi").getProperty("/resumeDialog");
      var sTitle = String(oDlg.title || "").trim();
      var sRawText = String(oDlg.rawText || "").trim();
      if (!sTitle) {
        MessageBox.error(this._t("errResumeTitleRequired"));
        return;
      }
      if (sRawText.length < 20) {
        MessageBox.error(this._t("errResumeTextTooShort"));
        return;
      }

      this._ensureProfileId()
        .then(function (sProfileId) {
          var oPayload = {
            title: sTitle,
            sourceFormat: oDlg.sourceFormat || "PLAIN_TEXT",
            isPrimary: Boolean(oDlg.isPrimary),
            rawText: sRawText
          };
          if (oDlg.isEdit && oDlg.ID) {
            return api.request(oModel, "Resumes(" + oDlg.ID + ")", {
              method: "PATCH",
              body: JSON.stringify(oPayload)
            });
          }
          oPayload.profile_ID = sProfileId;
          return api.request(oModel, "Resumes", {
            method: "POST",
            body: JSON.stringify(oPayload)
          });
        })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function () {
          that.onCloseResumeDialog();
          return Promise.all([that._loadProfile(), that._loadResumes()]);
        })
        .then(function () {
          MessageToast.show(that._t("msgResumeSaved"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onCloseResumeDialog: function () {
      this._closeFragment("_pResumeDialog");
    },

    onGenerateResumeFromProfile: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      api.request(oModel, "generateResumeFromProfile", {
        method: "POST",
        body: "{}"
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oRes) {
          return that._loadResumes().then(function () {
            MessageToast.show(that._t("msgResumeGenerated", [oRes.qualityScore || 0]));
          });
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onSetPrimaryResume: function (oEvent) {
      var that = this;
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      var oModel = this.getOwnerComponent().getModel();
      api.request(oModel, "Resumes(" + oRow.ID + ")/WatchService.setAsPrimary", {
        method: "POST",
        body: "{}"
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return that._loadResumes();
        })
        .then(function () {
          MessageToast.show(that._t("msgResumeSetPrimary"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onDeleteResume: function (oEvent) {
      var that = this;
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      var oModel = this.getOwnerComponent().getModel();
      api.request(oModel, "Resumes(" + oRow.ID + ")", { method: "DELETE" })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return that._loadResumes();
        })
        .then(function () {
          MessageToast.show(that._t("msgRecordDeleted"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onDeleteResumeAnalysis: function (oEvent) {
      var that = this;
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      var oModel = this.getOwnerComponent().getModel();
      api.request(oModel, "ResumeAnalyses(" + oRow.ID + ")", { method: "DELETE" })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return that._loadResumes();
        })
        .then(function () {
          MessageToast.show(that._t("msgRecordDeleted"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onOpenImportResume: function () {
      var oUi = this.getView().getModel("profileUi");
      oUi.setProperty("/importDialog", {
        inputMode: "FILE",
        fileName: "",
        mimeType: "",
        contentBase64: "",
        rawText: "",
        sourceFormat: "PLAIN_TEXT",
        parsed: false,
        parsing: false,
        applying: false,
        title: "",
        mergeMode: "MERGE",
        setAsPrimary: true,
        qualityScore: 0,
        profile: {},
        experiences: [],
        educations: [],
        skills: [],
        privacyWarnings: [],
        recommendations: [],
        disclaimer: ""
      });
      this._openFragment("_pImportResumeDialog", "watch.watches.view.ImportResumeDialog");
      var oUploader = this.byId("resumeFileUploader");
      if (oUploader && oUploader.clear) {
        oUploader.clear();
      }
    },

    onImportInputModeChange: function (oEvent) {
      var sKey = oEvent.getParameter("item").getKey();
      this.getView().getModel("profileUi").setProperty("/importDialog/inputMode", sKey);
    },

    onImportFileChange: function (oEvent) {
      var that = this;
      var oUi = this.getView().getModel("profileUi");
      var aFiles = oEvent.getParameter("files");
      var oFile = aFiles && aFiles[0];
      if (!oFile) {
        return;
      }
      if (oFile.size > 3 * 1024 * 1024) {
        MessageBox.error(this._t("errResumeFileTooLarge"));
        return;
      }
      var oReader = new FileReader();
      oReader.onload = function (e) {
        var sDataUrl = String((e && e.target && e.target.result) || "");
        var iComma = sDataUrl.indexOf(",");
        var sBase64 = iComma >= 0 ? sDataUrl.slice(iComma + 1) : sDataUrl;
        oUi.setProperty("/importDialog/fileName", oFile.name);
        oUi.setProperty("/importDialog/mimeType", oFile.type || "");
        oUi.setProperty("/importDialog/contentBase64", sBase64);
        oUi.setProperty("/importDialog/parsed", false);
      };
      oReader.onerror = function () {
        MessageBox.error(that._t("errResumeFileRead"));
      };
      oReader.readAsDataURL(oFile);
    },

    onParseImportResume: function () {
      var that = this;
      var oUi = this.getView().getModel("profileUi");
      var oDlg = oUi.getProperty("/importDialog");
      var oModel = this.getOwnerComponent().getModel();

      var oBody = oDlg.inputMode === "FILE"
        ? {
          fileName: oDlg.fileName || null,
          mimeType: oDlg.mimeType || null,
          contentBase64: oDlg.contentBase64 || null,
          rawText: null
        }
        : {
          fileName: null,
          mimeType: null,
          contentBase64: null,
          rawText: oDlg.rawText || null
        };

      if (oDlg.inputMode === "FILE" && !oBody.contentBase64) {
        MessageBox.warning(this._t("warnSelectResumeFile"));
        return;
      }
      if (oDlg.inputMode === "TEXT" && String(oBody.rawText || "").trim().length < 20) {
        MessageBox.warning(this._t("errResumeTextTooShort"));
        return;
      }

      oUi.setProperty("/importDialog/parsing", true);
      api.request(oModel, "parseUploadedResume", {
        method: "POST",
        body: JSON.stringify(oBody)
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oPreview) {
          var oProf = Object.assign({}, oPreview.profile || {});
          oProf.languagesText = Array.isArray(oProf.languages) ? oProf.languages.join(", ") : "";
          oProf.certificationsText = Array.isArray(oProf.certifications) ? oProf.certifications.join(", ") : "";
          oUi.setProperty("/importDialog/parsing", false);
          oUi.setProperty("/importDialog/parsed", true);
          oUi.setProperty("/importDialog/rawText", oPreview.rawText || "");
          oUi.setProperty("/importDialog/sourceFormat", oPreview.sourceFormat || "PLAIN_TEXT");
          oUi.setProperty("/importDialog/title", oPreview.suggestedTitle || "");
          oUi.setProperty("/importDialog/qualityScore", oPreview.qualityScore || 0);
          oUi.setProperty("/importDialog/profile", oProf);
          oUi.setProperty("/importDialog/experiences", oPreview.experiences || []);
          oUi.setProperty("/importDialog/educations", oPreview.educations || []);
          oUi.setProperty("/importDialog/skills", oPreview.skills || []);
          oUi.setProperty("/importDialog/privacyWarnings", oPreview.privacyWarnings || []);
          oUi.setProperty("/importDialog/recommendations", oPreview.recommendations || []);
          oUi.setProperty("/importDialog/disclaimer", oPreview.disclaimer || "");
        })
        .catch(function (oErr) {
          oUi.setProperty("/importDialog/parsing", false);
          MessageBox.error(oErr.message);
        });
    },

    onApplyImportResume: function () {
      var that = this;
      var oUi = this.getView().getModel("profileUi");
      var oDlg = oUi.getProperty("/importDialog");
      var oModel = this.getOwnerComponent().getModel();
      var oProf = Object.assign({}, oDlg.profile || {});

      oProf.languages = String(oProf.languagesText || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      oProf.certifications = String(oProf.certificationsText || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      delete oProf.languagesText;
      delete oProf.certificationsText;

      var sParsedJson = JSON.stringify({
        profile: oProf,
        experiences: oDlg.experiences || [],
        educations: oDlg.educations || [],
        skills: oDlg.skills || []
      });

      oUi.setProperty("/importDialog/applying", true);
      api.request(oModel, "applyResumeToProfile", {
        method: "POST",
        body: JSON.stringify({
          title: oDlg.title || null,
          rawText: oDlg.rawText,
          sourceFormat: oDlg.sourceFormat || "PLAIN_TEXT",
          parsedProfileJson: sParsedJson,
          mergeMode: oDlg.mergeMode || "MERGE",
          setAsPrimary: Boolean(oDlg.setAsPrimary)
        })
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function (oRes) {
          oUi.setProperty("/importDialog/applying", false);
          that.onCloseImportResume();
          return Promise.all([that._loadProfile(), that._loadResumes()]).then(function () {
            var oStats = oRes.stats || {};
            MessageToast.show(that._t("msgResumeAppliedToProfile", [
              oStats.experiencesAdded || 0,
              oStats.educationsAdded || 0,
              oStats.skillsAdded || 0
            ]));
          });
        })
        .catch(function (oErr) {
          oUi.setProperty("/importDialog/applying", false);
          MessageBox.error(oErr.message);
        });
    },

    onCloseImportResume: function () {
      this._closeFragment("_pImportResumeDialog");
    },

    onOpenResumeRecommendations: function (oEvent) {
      var oRow = oEvent.getSource().getBindingContext("profileUi").getObject();
      this.getView().getModel("profileUi").setProperty("/recDialog", {
        title: oRow.title || "",
        version: oRow.version || 1,
        qualityScore: oRow.qualityScore || 0,
        privacyWarnings: oRow.privacyWarnings || [],
        recommendations: oRow.generalRecommendations || []
      });
      this._openFragment("_pResumeRecDialog", "watch.watches.view.ResumeRecommendationsDialog");
    },

    onCloseResumeRecommendations: function () {
      this._closeFragment("_pResumeRecDialog");
    },

    // ── Privacidad y Supresión (Ley 1581 de 2012) ────

    onSavePrivacyPress: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();
      var oPrivacy = this.getView().getModel("profileUi").getProperty("/privacy");

      if (!oPrivacy.accepted) {
        MessageBox.warning(this._t("warnPrivacyAcceptRequired"));
        return;
      }

      api.request(oModel, "updatePrivacyConsent", {
        method: "POST",
        body: JSON.stringify({
          accepted: true,
          retentionDays: Number(oPrivacy.retentionDays || 180)
        })
      })
        .then(function (r) {
          if (!r.ok) { return parseError(r); }
          return r.json();
        })
        .then(function () {
          return that._loadProfile();
        })
        .then(function () {
          MessageToast.show(that._t("msgPrivacySaved"));
        })
        .catch(function (oErr) {
          MessageBox.error(oErr.message);
        });
    },

    onDeleteAllProfilePress: function () {
      var that = this;
      var oModel = this.getOwnerComponent().getModel();

      MessageBox.confirm(this._t("confirmDeleteAllProfile"), {
        title: this._t("confirmDeleteAllProfileTitle"),
        actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
        emphasizedAction: MessageBox.Action.CANCEL,
        onClose: function (sAction) {
          if (sAction !== MessageBox.Action.DELETE) {
            return;
          }
          api.request(oModel, "deleteMyProfileData", {
            method: "POST",
            body: "{}"
          })
            .then(function (r) {
              if (!r.ok) { return parseError(r); }
              return r.json();
            })
            .then(function (oRes) {
              MessageToast.show(that._t("msgProfileDeletedAll", [oRes.unlinkedWatches || 0]));
              return Promise.all([that._loadProfile(), that._loadResumes()]);
            })
            .catch(function (oErr) {
              MessageBox.error(oErr.message);
            });
        }
      });
    },

    _openFragment: function (sProp, sFragmentName) {
      var oView = this.getView();
      if (!this[sProp]) {
        this[sProp] = Fragment.load({
          id: oView.getId(),
          name: sFragmentName,
          controller: this
        }).then(function (oDialog) {
          oView.addDependent(oDialog);
          return oDialog;
        });
      }
      this[sProp].then(function (oDialog) {
        oDialog.open();
      });
    },

    _closeFragment: function (sProp) {
      if (this[sProp]) {
        this[sProp].then(function (oDialog) {
          oDialog.close();
        });
      }
    }

  });
});
