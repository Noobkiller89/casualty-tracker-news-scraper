import axios from "axios";

const API_BASE = "http://localhost:4000";
const ADMIN_PW = "<your-own-password>";
const headers = { "x-admin-password": ADMIN_PW };

async function runTest() {
  console.log("🚀 Starting live integration tests...");

  const uniqueSuffix = Date.now();
  const companyAName = `TestCompanyA_${uniqueSuffix}`;
  const companyAId = companyAName.toLowerCase().replace(/\s+/g, "-");
  
  const companyBName = `TestCompanyB_${uniqueSuffix}`;
  const companyBId = companyBName.toLowerCase().replace(/\s+/g, "-");

  // 1. Get initial stats
  const initialStatsRes = await axios.get(`${API_BASE}/api/stats`);
  const initialStats = initialStatsRes.data;
  console.log("Initial stats:", initialStats);

  // 2. Submit new report as user
  console.log(`\n1. Submitting a new citizen report for company '${companyAName}'...`);
  const reportData = {
    fecha_incidente: "2026-05-20",
    compania_nombre: companyAName,
    num_fallecidos: 2,
    num_heridos: 5,
    tipo: "muerte_siniestro",
    fuente_url: `https://example.com/noticia-${companyAId}-test-${uniqueSuffix}`,
    placa_bus: "PCC-1111",
  };
  
  await axios.post(`${API_BASE}/api/incidentes`, reportData);
  console.log("Report submitted successfully.");

  // Verify stats unchanged
  let statsRes = await axios.get(`${API_BASE}/api/stats`);
  if (statsRes.data.total_muertes !== initialStats.total_muertes) {
    throw new Error("FAIL: Stats changed on pending report submission!");
  }
  console.log("PASS: Stats did not change for pending report.");

  // 3. Find the pending incident ID in admin list
  console.log("\n2. Finding the incident ID in admin panel...");
  const adminListRes = await axios.get(`${API_BASE}/api/admin/incidentes`, { headers });
  const pendingInc = adminListRes.data.find(i => i.fuente_url === reportData.fuente_url);
  if (!pendingInc) {
    throw new Error("FAIL: Incident not found in admin list!");
  }
  const incidentId = pendingInc.id;
  console.log(`Found incident ID: ${incidentId}`);

  // 4. Verify the report
  console.log("\n3. Verifying the report...");
  await axios.put(`${API_BASE}/api/admin/incidentes/${incidentId}`, {
    estado_verificacion: "verificado"
  }, { headers });
  console.log("Incident marked as verified.");

  // Check stats incremented
  statsRes = await axios.get(`${API_BASE}/api/stats`);
  console.log("Stats after verification:", statsRes.data);
  if (statsRes.data.total_muertes !== initialStats.total_muertes + 2 ||
      statsRes.data.total_heridos !== initialStats.total_heridos + 5 ||
      statsRes.data.total_incidentes !== initialStats.total_incidentes + 1) {
    throw new Error("FAIL: Global stats were not incremented correctly upon verification!");
  }
  console.log("PASS: Global stats correctly incremented.");

  // Check company ranking
  let rankingRes = await axios.get(`${API_BASE}/api/ranking/companias`);
  const companyARank = rankingRes.data.find(c => c.id === companyAId);
  console.log("Company A rank:", companyARank);
  if (!companyARank || companyARank.contador_muertes !== 2 || companyARank.contador_heridos !== 5 || companyARank.contador_incidentes !== 1) {
    throw new Error("FAIL: Company ranking counters are incorrect!");
  }
  console.log("PASS: Company ranking correctly incremented.");

  // 5. Edit the incident's values and change company to Company B
  console.log(`\n4. Editing the verified incident (changing values and company to '${companyBName}')...`);
  await axios.put(`${API_BASE}/api/admin/incidentes/${incidentId}`, {
    compania_nombre: companyBName,
    num_fallecidos: 4,
    num_heridos: 10
  }, { headers });
  console.log("Incident updated.");

  // Check stats updated (new delta: total +4 deaths, +10 injured)
  statsRes = await axios.get(`${API_BASE}/api/stats`);
  console.log("Stats after edit:", statsRes.data);
  if (statsRes.data.total_muertes !== initialStats.total_muertes + 4 ||
      statsRes.data.total_heridos !== initialStats.total_heridos + 10 ||
      statsRes.data.total_incidentes !== initialStats.total_incidentes + 1) {
    throw new Error("FAIL: Global stats did not update correctly after edit!");
  }
  console.log("PASS: Global stats correctly adjusted after edit.");

  // Check rankings for Company A and Company B
  rankingRes = await axios.get(`${API_BASE}/api/ranking/companias`);
  const oldCompRank = rankingRes.data.find(c => c.id === companyAId);
  const newCompRank = rankingRes.data.find(c => c.id === companyBId);
  console.log("Company B rank:", newCompRank);
  console.log("Company A rank after change:", oldCompRank);

  if (oldCompRank && oldCompRank.contador_muertes !== 0) {
    throw new Error("FAIL: Old company counts were not decremented!");
  }
  if (!newCompRank || newCompRank.contador_muertes !== 4 || newCompRank.contador_heridos !== 10 || newCompRank.contador_incidentes !== 1) {
    throw new Error("FAIL: New company counts were not updated correctly!");
  }
  console.log("PASS: Company counters correctly updated/transferred.");

  // 6. Mark as duplicate
  console.log("\n5. Marking the verified incident as a duplicate...");
  await axios.post(`${API_BASE}/api/admin/incidentes/${incidentId}/mark-dup`, {
    parent_id: "parent-test-id",
    tipo: "muerte_siniestro"
  }, { headers });
  console.log("Incident marked as duplicate.");

  // Check stats decremented back to initial
  statsRes = await axios.get(`${API_BASE}/api/stats`);
  console.log("Stats after marking duplicate:", statsRes.data);
  if (statsRes.data.total_muertes !== initialStats.total_muertes ||
      statsRes.data.total_heridos !== initialStats.total_heridos ||
      statsRes.data.total_incidentes !== initialStats.total_incidentes) {
    throw new Error("FAIL: Stats were not decremented back when marked duplicate!");
  }
  console.log("PASS: Stats correctly decremented when marked duplicate.");

  // Check Company B ranking decremented
  rankingRes = await axios.get(`${API_BASE}/api/ranking/companias`);
  const companyBRankAfterDup = rankingRes.data.find(c => c.id === companyBId);
  console.log("Company B rank after duplicate:", companyBRankAfterDup);
  if (companyBRankAfterDup && companyBRankAfterDup.contador_muertes !== 0) {
    throw new Error("FAIL: Company ranking was not decremented back when marked duplicate!");
  }
  console.log("PASS: Company ranking correctly decremented.");

  // 7. Restore and Delete
  console.log("\n6. Restoring to verified and then deleting...");
  await axios.put(`${API_BASE}/api/admin/incidentes/${incidentId}`, {
    estado_verificacion: "verificado"
  }, { headers });
  
  console.log("Deleting...");
  await axios.delete(`${API_BASE}/api/admin/incidentes/${incidentId}`, { headers });
  console.log("Incident deleted.");

  // Check stats decremented back to initial
  statsRes = await axios.get(`${API_BASE}/api/stats`);
  console.log("Stats after deletion:", statsRes.data);
  if (statsRes.data.total_muertes !== initialStats.total_muertes ||
      statsRes.data.total_heridos !== initialStats.total_heridos ||
      statsRes.data.total_incidentes !== initialStats.total_incidentes) {
    throw new Error("FAIL: Stats were not decremented back upon deletion!");
  }
  console.log("PASS: Stats correctly decremented on deletion.");

  console.log("\n🎉 ALL TESTS PASSED! THE INTEGRATION SERIOUSLY WORKS!");
}

runTest().catch((err) => {
  console.error("\n❌ TEST FAILED:", err.message);
  if (err.response) {
    console.error("Response data:", err.response.data);
  }
  process.exit(1);
});
