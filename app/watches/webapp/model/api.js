sap.ui.define([], function () {
  "use strict";

  var sCachedToken = null;

  function fetchCsrfToken(sBaseUrl) {
    return fetch(sBaseUrl, {
      method: "GET",
      headers: { "X-CSRF-Token": "Fetch", Accept: "application/json" },
      credentials: "same-origin"
    }).then(function (oRes) {
      sCachedToken = oRes.headers.get("x-csrf-token") || null;
      return sCachedToken;
    });
  }

  function doFetch(sUrl, oOptions, sToken) {
    var mHeaders = Object.assign({ Accept: "application/json" }, oOptions.headers || {});
    if (oOptions.body !== undefined && !mHeaders["Content-Type"]) {
      mHeaders["Content-Type"] = "application/json";
    }
    if (sToken) {
      mHeaders["X-CSRF-Token"] = sToken;
    }
    return fetch(sUrl, Object.assign({}, oOptions, {
      headers: mHeaders,
      credentials: "same-origin"
    }));
  }

  return {
    /**
     * Ejecuta peticiones contra OData v4 manejando CSRF tokens en SAP BTP AppRouter.
     */
    request: function (oModel, sPath, oOptions) {
      var oOpts = oOptions || {};
      var sMethod = (oOpts.method || "GET").toUpperCase();
      var sBaseUrl = oModel.getServiceUrl();
      var sUrl = sBaseUrl + sPath;

      if (sMethod === "GET" || sMethod === "HEAD") {
        return doFetch(sUrl, oOpts, null);
      }

      var pToken = sCachedToken ? Promise.resolve(sCachedToken) : fetchCsrfToken(sBaseUrl);
      return pToken.then(function (sToken) {
        return doFetch(sUrl, oOpts, sToken).then(function (oRes) {
          if (oRes.status === 403 && oRes.headers.get("x-csrf-token") === "required") {
            return fetchCsrfToken(sBaseUrl).then(function (sNewToken) {
              return doFetch(sUrl, oOpts, sNewToken);
            });
          }
          return oRes;
        });
      });
    }
  };
});
