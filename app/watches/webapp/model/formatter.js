sap.ui.define([], function () {
  "use strict";

  var oBundle;

  function text(sKey) {
    return oBundle ? oBundle.getText(sKey) : sKey;
  }

  var TYPE_ICONS = {
    JOB: "sap-icon://employee-lookup",
    PRODUCT: "sap-icon://cart",
    PRICE: "sap-icon://lead",
    STOCK: "sap-icon://shipping-status",
    CONTENT: "sap-icon://document-text",
    CUSTOM: "sap-icon://settings"
  };

  var CATEGORY_ICONS = {
    JOB_SAP_ERP: "sap-icon://business-objects-experience",
    JOB_SOFTWARE_DEV: "sap-icon://syntax",
    JOB_CLOUD_DEVOPS: "sap-icon://cloud",
    JOB_DATA_AI: "sap-icon://artificial-intelligence",
    JOB_CYBERSECURITY: "sap-icon://shield",
    JOB_PRODUCT_AGILE: "sap-icon://manager-insight",
    JOB_BUSINESS_FINANCE: "sap-icon://lead",
    JOB_ADMIN_HR: "sap-icon://group",
    JOB_MARKETING_SALES: "sap-icon://marketing-campaign",
    JOB_OPERATIONS_LOGISTICS: "sap-icon://shipping-status",
    JOB_ENGINEERING_INDUSTRIAL: "sap-icon://factory",
    JOB_EDUCATION_LEGAL: "sap-icon://learning-assistant",
    JOB_HEALTH_SCIENCE: "sap-icon://stethoscope",
    JOB_DESIGN_CREATIVE: "sap-icon://palette",
    PROD_FOOTWEAR: "sap-icon://retail-store",
    PROD_TECH: "sap-icon://laptop",
    PROD_GAMING: "sap-icon://competitor",
    PROD_HOME: "sap-icon://home",
    PROD_FASHION: "sap-icon://Scissors",
    PROD_SPORTS: "sap-icon://physical-activity",
    OTHER: "sap-icon://tag"
  };

  var STATUS_STATES = {
    ACTIVE: "Success",
    PAUSED: "Warning",
    TRIGGERED: "Error",
    ARCHIVED: "None"
  };

  var STATUS_ICONS = {
    ACTIVE: "sap-icon://status-positive",
    PAUSED: "sap-icon://status-inactive",
    TRIGGERED: "sap-icon://status-error",
    ARCHIVED: "sap-icon://status-completed"
  };

  var VERDICT_STATES = {
    BUY_NOW: "Success",
    GOOD_DEAL: "Information",
    WAIT: "None",
    OUTLIER: "Warning"
  };

  var VERDICT_ICONS = {
    BUY_NOW: "sap-icon://accept",
    GOOD_DEAL: "sap-icon://thumb-up",
    WAIT: "sap-icon://history",
    OUTLIER: "sap-icon://alert"
  };

  var APP_STATUS_STATES = {
    NEW: "Information",
    SAVED: "Warning",
    APPLIED: "Success",
    INTERVIEWING: "Success",
    OFFER: "Success",
    DISCARDED: "None"
  };

  var RUN_STATUS_STATES = {
    SUCCESS: "Success",
    PARTIAL: "Warning",
    FAILED: "Error",
    SKIPPED: "None"
  };

  var RUN_STATUS_ICONS = {
    SUCCESS: "sap-icon://accept",
    PARTIAL: "sap-icon://warning",
    FAILED: "sap-icon://error",
    SKIPPED: "sap-icon://status-inactive"
  };

  var LINK_STATUS_STATES = {
    ACTIVE: "Success",
    EXPIRED: "Error",
    INVALID_LINK: "Error",
    UNVERIFIED: "Information",
    SIMULATED: "Warning"
  };

  var LINK_STATUS_ICONS = {
    ACTIVE: "sap-icon://status-positive",
    EXPIRED: "sap-icon://status-error",
    INVALID_LINK: "sap-icon://broken-link",
    UNVERIFIED: "sap-icon://hint",
    SIMULATED: "sap-icon://lab"
  };

  var COLD_START_STATES = {
    QUERY_ONLY: "Warning",
    PARTIAL_PROFILE: "Information",
    FULL_PROFILE: "Success"
  };

  return {
    setBundle: function (oResourceBundle) {
      oBundle = oResourceBundle;
    },

    typeText: function (s) { return s ? text("type." + s) : ""; },
    typeIcon: function (s) { return TYPE_ICONS[s] || "sap-icon://question-mark"; },
    categoryText: function (s) { return s ? text("category." + s) : text("category.OTHER"); },
    categoryIcon: function (s) { return CATEGORY_ICONS[s] || "sap-icon://tag"; },
    frequencyText: function (s) { return s ? text("frequency." + s) : ""; },
    statusText: function (s) { return s ? text("status." + s) : ""; },
    statusState: function (s) { return STATUS_STATES[s] || "None"; },
    statusIcon: function (s) { return STATUS_ICONS[s] || ""; },

    verdictText: function (s) { return s ? text("verdict." + s) : ""; },
    verdictState: function (s) { return VERDICT_STATES[s] || "None"; },
    verdictIcon: function (s) { return VERDICT_ICONS[s] || ""; },
    appStatusText: function (s) { return s ? text("appStatus." + s) : text("appStatus.NEW"); },
    appStatusState: function (s) { return APP_STATUS_STATES[s] || "None"; },
    favoriteIcon: function (bSaved) { return bSaved ? "sap-icon://favorite" : "sap-icon://unfavorite"; },
    notificationIcon: function (sKind) {
      if (sKind === "TARGET_PRICE" || sKind === "SUPER_DEAL") { return "sap-icon://tags"; }
      if (sKind === "NEW_JOB") { return "sap-icon://employee-lookup"; }
      if (sKind === "MENTOR_ACTION" || sKind === "PROFILE_GAP") { return "sap-icon://learning-assistant"; }
      return "sap-icon://bell";
    },
    runStatusText: function (s) { return s ? text("runStatus." + s) : ""; },
    runStatusState: function (s) { return RUN_STATUS_STATES[s] || "None"; },
    runStatusIcon: function (s) { return RUN_STATUS_ICONS[s] || ""; },
    runTriggerText: function (s) { return s ? text("runTrigger." + s) : ""; },
    linkStatusText: function (s) { return s ? text("linkStatus." + s) : text("linkStatus.UNVERIFIED"); },
    linkStatusState: function (s) { return LINK_STATUS_STATES[s] || "Information"; },
    linkStatusIcon: function (s) { return LINK_STATUS_ICONS[s] || "sap-icon://hint"; },
    coldStartText: function (s) { return s ? text("coldStart." + s) : text("coldStart.QUERY_ONLY"); },
    coldStartState: function (s) { return COLD_START_STATES[s] || "Warning"; },
    skillCategoryText: function (s) { return s ? text("skillCategory." + s) : ""; },
    skillLevelText: function (s) { return s ? text("skillLevel." + s) : ""; },
    seniorityText: function (s) { return s ? text("seniority." + s) : ""; },
    workModeText: function (s) { return s ? text("workMode." + s) : ""; },
    rankingModeText: function (s) { return s ? text("rankingMode." + s) : ""; },
    rankingBackendText: function (s) { return s ? text("rankingBackend." + s) : ""; },
    resumeFormatText: function (s) { return s ? text("resumeFormat." + s) : ""; },
    aiModeText: function (s) { return s ? text("aiMode." + s) : ""; },
    interviewTypeText: function (s) { return s ? text("interviewType." + s) : ""; },
    interviewStatusText: function (s) { return s ? text("interviewStatus." + s) : ""; },
    interviewStatusState: function (s) {
      if (s === "COMPLETED") { return "Success"; }
      if (s === "IN_PROGRESS") { return "Information"; }
      if (s === "ARCHIVED") { return "None"; }
      return "None";
    },
    interviewScoreState: function (vScore) {
      if (vScore === null || vScore === undefined || vScore === "") { return "None"; }
      var n = Number(vScore);
      if (isNaN(n)) { return "None"; }
      if (n >= 75) { return "Success"; }
      if (n >= 50) { return "Information"; }
      if (n >= 30) { return "Warning"; }
      return "Error";
    },
    formatDecimalScore: function (vScore) {
      if (vScore === null || vScore === undefined || vScore === "") { return "—"; }
      var n = Number(vScore);
      if (isNaN(n)) { return "—"; }
      return n.toFixed(1) + " / 100";
    },
    starStepState: function (bPresent) {
      return bPresent ? "Success" : "Warning";
    },
    mentorActionTypeText: function (s) { return s ? text("mentorAction." + s) : ""; },
    mentorActionTypeIcon: function (s) {
      var m = {
        COMPLETE_PROFILE: "sap-icon://person-placeholder",
        UPDATE_RESUME: "sap-icon://document-text",
        LEARN_SKILL: "sap-icon://learning-assistant",
        APPLY_JOB: "sap-icon://employee-lookup",
        PRACTICE_INTERVIEW: "sap-icon://discussion-2",
        ADJUST_PREFERENCES: "sap-icon://action-settings"
      };
      return m[s] || "sap-icon://lightbulb";
    },
    mentorStatusText: function (s) { return s ? text("mentorStatus." + s) : ""; },
    mentorStatusState: function (s) {
      if (s === "COMPLETED") { return "Success"; }
      if (s === "ACCEPTED") { return "Information"; }
      if (s === "PENDING") { return "Warning"; }
      return "None";
    },
    mentorPriorityText: function (iPrio) {
      if (Number(iPrio) === 1) { return text("priority.1"); }
      if (Number(iPrio) === 2) { return text("priority.2"); }
      return text("priority.3");
    },
    mentorPriorityState: function (iPrio) {
      if (Number(iPrio) === 1) { return "Error"; }
      if (Number(iPrio) === 2) { return "Warning"; }
      return "Information";
    },
    suggestionCategoryText: function (s) { return s ? text("suggestionCategory." + s) : ""; },
    suggestionPriorityText: function (iPrio) {
      if (iPrio === 1) { return text("priority.1"); }
      if (iPrio === 2) { return text("priority.2"); }
      return text("priority.3");
    },
    suggestionPriorityState: function (iPrio) {
      if (iPrio === 1) { return "Error"; }
      if (iPrio === 2) { return "Warning"; }
      return "Information";
    },
    fitScoreState: function (iScore) {
      var n = Number(iScore);
      if (isNaN(n)) { return "None"; }
      if (n >= 75) { return "Success"; }
      if (n >= 50) { return "Information"; }
      if (n >= 30) { return "Warning"; }
      return "None";
    },

    formatScorePct: function (vScore) {
      if (vScore === null || vScore === undefined || vScore === "") { return "—"; }
      var n = Number(vScore);
      if (isNaN(n)) { return "—"; }
      return Math.round(n * 100) + " %";
    },

    scoreState: function (vScore) {
      if (vScore === null || vScore === undefined || vScore === "") { return "None"; }
      var n = Number(vScore);
      if (isNaN(n)) { return "None"; }
      if (n >= 0.75) { return "Success"; }
      if (n >= 0.50) { return "Information"; }
      if (n >= 0.30) { return "Warning"; }
      return "None";
    },

    parseScoreExplanation: function (sJson) {
      if (!sJson) { return null; }
      try {
        var oExp = typeof sJson === "string" ? JSON.parse(sJson) : sJson;
        if (!oExp || !oExp.signals) { return null; }
        var oSignals = oExp.signals || {};
        var oWeights = oExp.weights || {};
        var aDefs = [
          { key: "lexical",     wKey: "w1", labelKey: "signal.lexical" },
          { key: "semantic",    wKey: "w2", labelKey: "signal.semantic" },
          { key: "skills",      wKey: "w3", labelKey: "signal.skills" },
          { key: "preferences", wKey: "w4", labelKey: "signal.preferences" }
        ];
        var aRows = aDefs.map(function (d) {
          var nSig = Number(oSignals[d.key] || 0);
          var nWeight = Number(oWeights[d.wKey] || 0);
          var iSigPct = Math.round(nSig * 100);
          var iWeightPct = Math.round(nWeight * 100);
          var sState = iSigPct >= 75 ? "Success" : (iSigPct >= 45 ? "Information" : "Warning");
          return {
            key: d.key,
            label: text(d.labelKey),
            scorePct: iSigPct,
            weightPct: iWeightPct,
            displayValue: iSigPct + " % (peso " + iWeightPct + " %)",
            state: iWeightPct === 0 ? "None" : sState
          };
        });
        return {
          rankingMode: oExp.rankingMode,
          rankingModeCode: oExp.rankingModeCode,
          rankingBackend: oExp.rankingBackend,
          modelId: oExp.modelId,
          fallbackReason: oExp.fallbackReason,
          coldStartMode: oExp.coldStartMode,
          finalScore: Number(oExp.finalScore || 0),
          finalScorePct: Math.round(Number(oExp.finalScore || 0) * 100) + " %",
          matchedSkills: Array.isArray(oExp.matchedSkills) ? oExp.matchedSkills : [],
          missingSkills: Array.isArray(oExp.missingSkills) ? oExp.missingSkills : [],
          preferenceNotes: Array.isArray(oExp.preferenceNotes) ? oExp.preferenceNotes : [],
          humanSummary: oExp.humanSummary || "",
          disclaimer: oExp.disclaimer || "",
          signalRows: aRows
        };
      } catch (e) {
        return null;
      }
    },

    workModeState: function (s) {
      if (s === "REMOTE") { return "Success"; }
      if (s === "HYBRID") { return "Information"; }
      return "None";
    },

    parseSkillsList: function (sJson) {
      if (!sJson) { return []; }
      try {
        var aParsed = typeof sJson === "string" ? JSON.parse(sJson) : sJson;
        if (!Array.isArray(aParsed)) { return []; }
        return aParsed
          .map(function (item) {
            return typeof item === "string"
              ? { name: item, category: "TECHNICAL" }
              : { name: item && item.name ? String(item.name) : "", category: (item && item.category) || "TECHNICAL" };
          })
          .filter(function (item) { return Boolean(item.name); });
      } catch (e) {
        return [];
      }
    },

    hasSkills: function (sJson) {
      return this.parseSkillsList(sJson).length > 0;
    },

    formatTopSkills: function (sJson, iMax) {
      var aList = this.parseSkillsList(sJson);
      if (!aList.length) { return ""; }
      var iLimit = iMax || 4;
      var aNames = aList.slice(0, iLimit).map(function (s) { return s.name; });
      if (aList.length > iLimit) {
        aNames.push("+" + (aList.length - iLimit));
      }
      return aNames.join(" · ");
    },

    isSearchType: function (s) {
      return s === "JOB" || s === "PRODUCT";
    },
    isJobType: function (s) {
      return s === "JOB";
    },
    isProductType: function (s) {
      return s === "PRODUCT";
    },
    isUrlType: function (s) {
      return s && s !== "JOB" && s !== "PRODUCT";
    },

    formatMoney: function (vValue, sCurrency) {
      if (vValue === null || vValue === undefined || vValue === "") {
        return "—";
      }
      var n = Number(vValue);
      if (isNaN(n)) {
        return String(vValue);
      }
      var sCurr = sCurrency || "COP";
      try {
        return new Intl.NumberFormat("es-CO", {
          style: "currency",
          currency: sCurr,
          maximumFractionDigits: sCurr === "COP" ? 0 : 2
        }).format(n);
      } catch (e) {
        return n.toLocaleString("es-CO") + " " + sCurr;
      }
    },

    formatSummary: function (sType, sQuery, sUrl, vBestPrice, sBestSource, iResultCount, sCurrency) {
      if (sType === "PRODUCT") {
        if (vBestPrice !== null && vBestPrice !== undefined) {
          return this.formatMoney(vBestPrice, sCurrency) + (sBestSource ? " · " + sBestSource : "");
        }
        return sQuery || "";
      }
      if (sType === "JOB") {
        return (iResultCount || 0) + " " + text("summaryJobsFound") + (sQuery ? " · " + sQuery : "");
      }
      return sUrl || sQuery || "";
    },

    toggleIcon: function (s) {
      return s === "ACTIVE" ? "sap-icon://media-pause" : "sap-icon://media-play";
    },
    toggleTooltip: function (s) {
      return s === "ACTIVE" ? text("tooltipPause") : text("tooltipActivate");
    },
    canToggle: function (s) {
      return s === "ACTIVE" || s === "PAUSED" || s === "TRIGGERED";
    }
  };
});
