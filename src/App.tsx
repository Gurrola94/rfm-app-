import { useState } from "react";
import { signOut, User } from "firebase/auth";
import { collection, addDoc, doc, updateDoc, serverTimestamp, deleteDoc, setDoc, writeBatch } from "firebase/firestore";
import { auth, db, firebaseConfigured } from "@/lib/firebase";
import logoRfm from "@/assets/logo_buhsab.png";
import { Shell } from "@/components/layout/Shell";
import { AREAS } from "@/constants";
import { DEMO_MATERIAL_REQUESTS, DEMO_REPORTS, DEMO_USERS } from "@/data/demo";
import { LoginScreen } from "@/features/auth/LoginScreen";
import { SplashScreen } from "@/features/auth/SplashScreen";
import { PerfilScreen } from "@/features/auth/PerfilScreen";
import { DetalleScreen } from "@/features/reportes/DetalleScreen";
import { HistorialScreen } from "@/features/reportes/HistorialScreen";
import { HomeScreen } from "@/features/reportes/HomeScreen";
import { MantenimientoScreen } from "@/features/reportes/MantenimientoScreen";
import { AvisosScreen } from "@/features/reportes/AvisosScreen";
import { NuevaFallaScreen } from "@/features/reportes/NuevaFallaScreen";
import { AdminMaterialHistoryScreen } from "@/features/material/AdminMaterialHistoryScreen";
import { AdminMaterialScreen } from "@/features/material/AdminMaterialScreen";
import { EspaciosScreen, GestionScreen } from "@/features/admin/GestionScreen";
import { AdminMyReportsScreen } from "@/features/admin/AdminMyReportsScreen";
import { UsuariosListaScreen } from "@/features/usuarios/UsuariosListaScreen";
import { UsuariosScreen } from "@/features/usuarios/UsuariosScreen";
import { AdminScreen } from "@/features/admin/AdminScreen";
import { useFirebaseSync } from "@/hooks/useFirebaseSync";
import { useAndroidBackButton, useStatusBarStyle } from "@/hooks/useNative";
import type { AppSpace, AppUser, Category, MaterialRequest, Report, Role, Screen, Tab, WorkNotice } from "@/types";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<Role>("docente");
  const [authLoading, setAuthLoading] = useState(firebaseConfigured);
  const [showSplash, setShowSplash] = useState(true);
  const [screen, setScreen] = useState<Screen>({ name: "login" });
  const [tab, setTab] = useState<Tab>("home");
  const [reports, setReports] = useState<Report[]>(firebaseConfigured ? [] : DEMO_REPORTS);
  const [materialRequests, setMaterialRequests] = useState<MaterialRequest[]>(firebaseConfigured ? [] : DEMO_MATERIAL_REQUESTS);
  const [workNotices, setWorkNotices] = useState<WorkNotice[]>([]);
  const [appUsers, setAppUsers] = useState<AppUser[]>(firebaseConfigured ? [] : DEMO_USERS);
  const [storedSpaces, setStoredSpaces] = useState<AppSpace[]>([]);
  const [sessionName, setSessionName] = useState("");
  // Demo mode user substitute
  const [demoUser] = useState({ uid: "demo-uid", email: "demo@buhsab.mx", displayName: "Demo" });


  useFirebaseSync({
    user,
    setUser,
    role,
    setRole,
    setAuthLoading,
    setScreen,
    setAppUsers,
    setSpaces: setStoredSpaces,
    setMaterialRequests,
    setWorkNotices,
    setReports,
    onSessionRestored: (u, r) => handleLogin(u, r),
  });

  useStatusBarStyle();
  useAndroidBackButton(handleHardwareBack);


  const effectiveUser = firebaseConfigured ? user : (demoUser as unknown as User);
  const baseSpaceOverrides = storedSpaces.filter(
    (space) => space.isDefault && space.baseName,
  );
  const spaces: AppSpace[] = [
    ...AREAS.flatMap((baseName) => {
      const override = baseSpaceOverrides.find(
        (space) => space.baseName === baseName,
      );
      if (override?.deleted) return [];
      return [{
        id: override?.id ?? `base:${baseName}`,
        name: override?.name ?? baseName,
        createdAt: override?.createdAt ?? null,
        isDefault: true,
        baseName,
      }];
    }),
    ...storedSpaces.filter((space) => !space.isDefault && !space.deleted),
  ];

  function getBaseSpaceDocumentId(baseName: string) {
    return `__default__${encodeURIComponent(baseName)}`;
  }

  function handleLogin(u: User | null, r: Role, email?: string) {
    setUser(u);
    setSessionName(u?.displayName || (u?.email ?? email ?? "").split("@")[0]);
    setRole(r);
    setScreen(r === "tecnico" ? { name: "mantenimiento" } : r === "admin" ? { name: "admin" } : { name: "home" });
    setTab("home");
  }

  async function handleAddSpace(name: string) {
    const cleanName = name.trim();
    if (!cleanName) {
      throw new Error("El nombre del espacio es obligatorio.");
    }
    if (spaces.some((space) => space.name.toLocaleLowerCase("es-MX") === cleanName.toLocaleLowerCase("es-MX"))) {
      throw new Error("El espacio ya está registrado.");
    }

    if (firebaseConfigured) {
      if (!db) {
        throw new Error("Firestore no está disponible.");
      }
      await addDoc(collection(db, "spaces"), {
        name: cleanName,
        createdAt: serverTimestamp(),
      });
      return;
    }

    setStoredSpaces((current) => [
      ...current,
      { id: `demo-space-${Date.now()}`, name: cleanName, createdAt: null },
    ]);
  }

  async function handleUpdateSpace(space: AppSpace, name: string) {
    const cleanName = name.trim();
    if (!cleanName) throw new Error("El nombre del espacio es obligatorio.");
    if (
      spaces.some(
        (existing) =>
          existing.id !== space.id &&
          existing.name.toLocaleLowerCase("es-MX") === cleanName.toLocaleLowerCase("es-MX"),
      )
    ) {
      throw new Error("El espacio ya está registrado.");
    }

    if (space.isDefault) {
      const baseName = space.baseName;
      if (!baseName) throw new Error("No se encontró el espacio base.");
      const id = space.id.startsWith("base:")
        ? getBaseSpaceDocumentId(baseName)
        : space.id;
      const updatedSpace: AppSpace = {
        id,
        name: cleanName,
        createdAt: space.createdAt ?? null,
        isDefault: true,
        baseName,
      };
      if (firebaseConfigured) {
        if (!db) throw new Error("Firestore no está disponible.");
        await setDoc(
          doc(db, "spaces", id),
          {
            name: cleanName,
            baseName,
            isDefault: true,
            deleted: false,
            createdAt: space.createdAt ?? serverTimestamp(),
          },
          { merge: true },
        );
      } else {
        setStoredSpaces((current) => [
          ...current.filter((stored) => stored.baseName !== baseName),
          updatedSpace,
        ]);
      }
      return;
    }

    if (firebaseConfigured) {
      if (!db) throw new Error("Firestore no está disponible.");
      await updateDoc(doc(db, "spaces", space.id), { name: cleanName });
    } else {
      setStoredSpaces((current) =>
        current.map((stored) =>
          stored.id === space.id ? { ...stored, name: cleanName } : stored,
        ),
      );
    }
  }

  async function handleDeleteSpace(space: AppSpace) {
    if (space.isDefault) {
      const baseName = space.baseName;
      if (!baseName) throw new Error("No se encontró el espacio base.");
      const id = space.id.startsWith("base:")
        ? getBaseSpaceDocumentId(baseName)
        : space.id;
      if (firebaseConfigured) {
        if (!db) throw new Error("Firestore no está disponible.");
        await setDoc(
          doc(db, "spaces", id),
          {
            name: space.name,
            baseName,
            isDefault: true,
            deleted: true,
            createdAt: space.createdAt ?? serverTimestamp(),
          },
          { merge: true },
        );
      } else {
        setStoredSpaces((current) => [
          ...current.filter((stored) => stored.baseName !== baseName),
          {
            ...space,
            id,
            isDefault: true,
            deleted: true,
          },
        ]);
      }
      return;
    }

    if (firebaseConfigured) {
      if (!db) throw new Error("Firestore no está disponible.");
      await deleteDoc(doc(db, "spaces", space.id));
    } else {
      setStoredSpaces((current) =>
        current.filter((stored) => stored.id !== space.id),
      );
    }
  }

  async function handleRequestStatus(id: string, status: "Aprobada" | "Rechazada" | "Cancelada") {
    if (firebaseConfigured && db) {
      await updateDoc(doc(db, "materialRequests", id), { status });
    } else {
      setMaterialRequests((current) => current.map((request) => request.id === id ? { ...request, status } : request));
    }
  }

  async function handleCreateWorkNotice(notice: Pick<WorkNotice, "place" | "time" | "activity" | "materials">) {
    if (role !== "tecnico" || !effectiveUser) {
      throw new Error("Solo el técnico puede publicar avisos de trabajo.");
    }

    const requestedMaterials = notice.materials?.trim();
    const cleanNotice = {
      place: notice.place.trim(),
      time: notice.time,
      activity: notice.activity.trim(),
      ...(requestedMaterials ? { materials: requestedMaterials } : {}),
      createdBy: sessionName || effectiveUser.email || "Técnico",
      createdByUid: effectiveUser.uid,
    };

    if (
      !cleanNotice.place ||
      !spaces.some((space) => space.name === cleanNotice.place) ||
      !cleanNotice.time ||
      !cleanNotice.activity
    ) {
      throw new Error(
        "Selecciona un lugar registrado y completa la hora y el trabajo.",
      );
    }

    if (firebaseConfigured) {
      if (!db) throw new Error("Firestore no está disponible.");

      const noticeRef = doc(collection(db, "workNotices"));
      const batch = writeBatch(db);
      batch.set(noticeRef, {
        ...cleanNotice,
        createdAt: serverTimestamp(),
      });

      if (requestedMaterials) {
        const requestRef = doc(collection(db, "materialRequests"));
        batch.set(requestRef, {
          workNoticeId: noticeRef.id,
          material: requestedMaterials,
          observation: `Aviso de trabajo: ${cleanNotice.activity}. Lugar: ${cleanNotice.place}. Hora: ${cleanNotice.time}.`,
          requestedBy: cleanNotice.createdBy,
          status: "Pendiente de aprobación",
          createdAt: serverTimestamp(),
          tipo: "material",
        });
      }

      await batch.commit();
      return;
    }

    const noticeId = `demo-notice-${Date.now()}`;
    setWorkNotices((current) => [
      {
        id: noticeId,
        ...cleanNotice,
        createdAt: null,
      },
      ...current,
    ]);

    if (requestedMaterials) {
      setMaterialRequests((current) => [
        {
          id: `demo-material-${Date.now()}`,
          workNoticeId: noticeId,
          material: requestedMaterials,
          observation: `Aviso de trabajo: ${cleanNotice.activity}. Lugar: ${cleanNotice.place}. Hora: ${cleanNotice.time}.`,
          requestedBy: cleanNotice.createdBy,
          status: "Pendiente de aprobación",
          createdAt: null,
          tipo: "material",
        },
        ...current,
      ]);
    }
  }

  async function handleCancelWorkNotice(id: string) {
    const notice = workNotices.find((current) => current.id === id);
    if (
      role !== "tecnico" ||
      !effectiveUser ||
      !notice ||
      notice.createdByUid !== effectiveUser.uid ||
      notice.status === "Cancelado"
    ) {
      throw new Error("No tienes permiso para cancelar este aviso.");
    }

    const pendingRequests = materialRequests.filter(
      (request) =>
        request.workNoticeId === id &&
        request.status === "Pendiente de aprobación",
    );

    if (firebaseConfigured) {
      if (!db) throw new Error("Firestore no está disponible.");

      const firestore = db;
      const batch = writeBatch(firestore);
      batch.update(doc(firestore, "workNotices", id), {
        status: "Cancelado",
      });
      pendingRequests.forEach((request) => {
        batch.update(doc(firestore, "materialRequests", request.id), {
          status: "Cancelada",
        });
      });
      await batch.commit();
    }

    setWorkNotices((current) =>
      current.map((item) =>
        item.id === id ? { ...item, status: "Cancelado" } : item,
      ),
    );
    setMaterialRequests((current) =>
      current.map((request) =>
        request.workNoticeId === id &&
        request.status === "Pendiente de aprobación"
          ? { ...request, status: "Cancelada" }
          : request,
      ),
    );
  }

  async function handleAddTechnician(email: string, temporaryPassword: string, role: "tecnico" | "admin") {
    const newUser: AppUser = {
      id: `user-${Date.now()}`,
      email,
      role,
      temporaryPassword,
    };
    if (firebaseConfigured && db) {
      const created = await addDoc(collection(db, "users"), {
        email,
        role,
        temporaryPassword,
        createdAt: serverTimestamp(),
      });
      setAppUsers((current) => [...current, { ...newUser, id: created.id }]);
    } else {
      setAppUsers((current) => [...current, newUser]);
    }
  }


    async function handleUpdateUserRole(id: string, role: Role) {
      if (firebaseConfigured && db) {
        await updateDoc(doc(db, "users", id), { role });
      }

      setAppUsers((current) =>
        current.map((appUser) =>
          appUser.id === id ? { ...appUser, role } : appUser
        )
      );
    }


  async function handleDeleteUser(id: string) {
    if (firebaseConfigured && db) {
      await deleteDoc(doc(db, "users", id));
    }
    setAppUsers((current) => current.filter((appUser) => appUser.id !== id));
  }

  async function handleCancelOwnReport(id: string, ownerRole: "docente" | "admin") {
    const report = reports.find((current) => current.id === id);
    if (
      role !== ownerRole ||
      !effectiveUser ||
      !report ||
      report.role !== ownerRole ||
      report.reportedByUid !== effectiveUser.uid ||
      report.status === "Resuelto" ||
      report.status === "Cancelado"
    ) {
      throw new Error("No tienes permiso para cancelar este reporte.");
    }

    if (firebaseConfigured) {
      if (!db) throw new Error("Firestore no está disponible.");
      await updateDoc(doc(db, "reports", id), { status: "Cancelado" });
    }
    setReports((current) =>
      current.map((currentReport) =>
        currentReport.id === id
          ? { ...currentReport, status: "Cancelado" }
          : currentReport,
      ),
    );
  }

  async function handleCancelReportByTeacher(id: string) {
    await handleCancelOwnReport(id, "docente");
  }

  async function handleCancelReportByAdmin(id: string) {
    await handleCancelOwnReport(id, "admin");
  }

  async function handleLogout() {
    if (firebaseConfigured && auth) await signOut(auth);
    setUser(null);
    setScreen({ name: "login" });
    setTab("home");
  }

  function handleOpenUsersList(listRole: "all" | Role) {
    setScreen({ name: "usuarios-list", role: listRole });
  }

  function handleOpenNotices() {
    setTab("home");
    setScreen({ name: "avisos" });
  }

  function handleTab(t: Tab) {
    setTab(t);
    if (t === "home") setScreen(role === "tecnico" ? { name: "mantenimiento" } : role === "admin" ? { name: "admin" } : { name: "home" });
    else if (t === "usuarios" && role === "admin") setScreen({ name: "gestion" });
    else if (t === "avisos" && role === "tecnico") setScreen({ name: "avisos" });
    else if (t === "reportes") setScreen({ name: "historial" });
    else if (t === "perfil") setScreen({ name: "perfil" });
  }

  // Botón "atrás" de Android: regresa a la pantalla anterior; devuelve false si debe cerrar la app
  function handleHardwareBack(): boolean {
    if (showSplash) { setShowSplash(false); return true; }
    switch (screen.name) {
      case "nueva":
        setScreen(screen.returnTo === "admin" ? { name: "admin" } : { name: "home" });
        return true;
      case "detalle":
        setScreen(screen.returnTo === "historial" ? { name: "historial" } : screen.returnTo === "admin-fallas" ? { name: "admin-fallas" } : screen.returnTo === "admin" ? { name: "admin" } : screen.returnTo === "admin-mis-reportes" ? { name: "admin-mis-reportes" } : { name: "mantenimiento" });
        return true;
      case "admin-fallas":
      case "admin-materiales":
      case "admin-apoyos":
      case "admin-materiales-historial":
      case "admin-mis-reportes":
        setScreen({ name: "admin" });
        return true;
      case "usuarios-list":
        setScreen({ name: "usuarios" });
        return true;
      case "usuarios":
        setScreen({ name: "gestion" });
        return true;
      case "gestion":
      case "espacios":
      case "avisos":
      case "historial":
      case "perfil":
        handleTab("home");
        return true;
      default:
        return false; // login, inicio de cada rol: cerrar la app
    }
  }

  // Siguiente folio consecutivo (solo se usa en modo demo)
  const nextFolio = String(reports.reduce((max, r) => Math.max(max, Number(r.folio) || 0), 0) + 1);
  const roleVisibleReports =
    role === "docente" && effectiveUser
      ? reports.filter((report) => report.reportedByUid === effectiveUser.uid)
      : reports;

  const selectedReport = screen.name === "detalle"
    ? roleVisibleReports.find((r) => r.id === (screen as { name: "detalle"; reportId: string }).reportId)
    : undefined;

  if (showSplash) {
    return (
      <Shell>
        <SplashScreen onDone={() => setShowSplash(false)} />
      </Shell>
    );
  }

  if (authLoading) {
    return (
      <Shell>
        <div className="flex-1 flex items-center justify-center bg-[#0e1f4d]">
          <img src={logoRfm} alt="RFM" className="w-24 h-24 object-contain animate-pulse" />
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      {/* Demo banner */}
      {!firebaseConfigured && screen.name !== "login" && (
        <div className="bg-amber-400 text-[#0e1f4d] text-[10px] font-extrabold text-center py-1 flex-none">
          MODO DEMO — configura Firebase para guardar datos reales
        </div>
      )}

      {screen.name === "login" && (
        <LoginScreen onLogin={handleLogin} demoMode={!firebaseConfigured} />
      )}

      {screen.name === "home" && effectiveUser && (
        <HomeScreen
          user={effectiveUser} role={role} reports={roleVisibleReports}
          onNewReport={(cat) => setScreen({ name: "nueva", preCategory: cat })}
          onCancelReport={role === "docente" ? handleCancelReportByTeacher : undefined}
          onOpenNotices={handleOpenNotices}
          onTab={handleTab} tab={tab}
        />
      )}

      {screen.name === "nueva" && effectiveUser && (
        <NuevaFallaScreen
          user={effectiveUser} role={role}
          preCategory={(screen as { name: "nueva"; preCategory?: Category }).preCategory}
          onBack={() => setScreen((screen as { name: "nueva"; returnTo?: "home" | "admin" }).returnTo === "admin" ? { name: "admin" } : { name: "home" })}
          demoMode={!firebaseConfigured}
          onDemoAdd={(r) => setReports((prev) => [r, ...prev])}
          areas={spaces.map((space) => space.name)}
          nextFolio={nextFolio}
        />
      )}

      {screen.name === "mantenimiento" && (
        <MantenimientoScreen
          reports={reports}
          onDetail={(id) => setScreen({ name: "detalle", reportId: id, returnTo: "mantenimiento" })}
          onTab={handleTab} tab={tab} technician
        />
      )}

      {screen.name === "avisos" && effectiveUser && (
        <AvisosScreen
          notices={workNotices}
          requests={materialRequests}
          spaces={spaces.map((space) => space.name)}
          role={role}
          currentUserId={effectiveUser.uid}
          onCreateNotice={handleCreateWorkNotice}
          onCancelNotice={handleCancelWorkNotice}
          onBack={() => handleTab("home")}
          onTab={handleTab}
          tab={tab}
        />
      )}

      {screen.name === "admin-fallas" && (
        <MantenimientoScreen reports={reports} onDetail={(id) => setScreen({ name: "detalle", reportId: id, returnTo: "admin-fallas" })} onTab={handleTab} tab={tab} readOnly title="Administracion" admin />
      )}

      {screen.name === "admin-materiales" && (
        <AdminMaterialScreen requests={materialRequests} onRequestStatus={(id, status) => void handleRequestStatus(id, status)} onViewHistory={() => setScreen({ name: "admin-materiales-historial" })} onTab={handleTab} tab={tab} />
      )}

      {screen.name === "admin-apoyos" && (
        <AdminMaterialScreen kind="apoyo_externo" requests={materialRequests} onRequestStatus={(id, status) => void handleRequestStatus(id, status)} onViewHistory={() => setScreen({ name: "admin-materiales-historial" })} onTab={handleTab} tab={tab} />
      )}

      {screen.name === "admin-materiales-historial" && (
        <AdminMaterialHistoryScreen requests={materialRequests} onTab={handleTab} tab={tab} />
      )}

      {screen.name === "detalle" && selectedReport && (
        <DetalleScreen
          report={selectedReport}
          viewerRole={role}
          onTab={handleTab}
          tab={tab}
          materialRequests={materialRequests}
          isHistory={screen.returnTo === "historial"}
          onBack={() => setScreen(screen.returnTo === "historial" ? { name: "historial" } : screen.returnTo === "admin-fallas" ? { name: "admin-fallas" } : screen.returnTo === "admin" ? { name: "admin" } : screen.returnTo === "admin-mis-reportes" ? { name: "admin-mis-reportes" } : { name: "mantenimiento" })}
          demoMode={!firebaseConfigured}
          onDemoUpdate={(id, data) =>
            setReports((prev) => prev.map((r) => r.id === id ? { ...r, ...data } : r))
          }
          onMaterialRequest={(request) => setMaterialRequests((current) => [request, ...current])}
          onRequestStatus={(id, status) => void handleRequestStatus(id, status)}
          requesterName={sessionName}
        />
      )}

      {screen.name === "historial" && (
        <HistorialScreen reports={roleVisibleReports} materialRequests={materialRequests} role={role} onDetail={(id) => setScreen({ name: "detalle", reportId: id, returnTo: "historial" })} onCancelReport={role === "docente" ? handleCancelReportByTeacher : undefined} onTab={handleTab} tab={tab} />
      )}

      {screen.name === "admin-mis-reportes" && (
        <AdminMyReportsScreen
          reports={reports}
          currentUserId={effectiveUser?.uid ?? ""}
          onDetail={(id) => setScreen({ name: "detalle", reportId: id, returnTo: "admin-mis-reportes" })}
          onCancelReport={handleCancelReportByAdmin}
          onTab={handleTab}
          tab={tab}
        />
      )}

      {screen.name === "gestion" && (
        <GestionScreen
          onOpenUsers={() => setScreen({ name: "usuarios" })}
          onOpenSpaces={() => setScreen({ name: "espacios" })}
          onTab={handleTab}
          tab={tab}
        />
      )}

        {screen.name === "usuarios" && (
          <UsuariosScreen
            users={appUsers}
            currentUserId={user?.uid ?? ""}
            onUpdateRole={handleUpdateUserRole}
            onDeleteUser={async (id) => {
              await handleDeleteUser(id);
            }}
            onOpenList={handleOpenUsersList}
            onBack={() => setScreen({ name: "gestion" })}
            onTab={handleTab}
            tab={tab}
          />
        )}

      {screen.name === "espacios" && (
        <EspaciosScreen
          spaces={spaces}
          onAddSpace={handleAddSpace}
          onUpdateSpace={handleUpdateSpace}
          onDeleteSpace={handleDeleteSpace}
          onBack={() => setScreen({ name: "gestion" })}
          onTab={handleTab}
          tab={tab}
        />
      )}


      {screen.name === "usuarios-list" && (
        <UsuariosListaScreen
          role={screen.role}
          users={appUsers}
          currentUserId={user?.uid ?? ""}
          onDeleteUser={handleDeleteUser}
          onUpdateUserRole={handleUpdateUserRole}
          onTab={handleTab}
          tab={tab}
        />
      )}

      {screen.name === "perfil" && effectiveUser && (
        <PerfilScreen user={effectiveUser} role={role} onLogout={handleLogout} onTab={handleTab} tab={tab} />
      )}

      {screen.name === "admin" && (
        <AdminScreen
          reports={reports}
          requests={materialRequests}
          currentUserId={effectiveUser?.uid ?? ""}
          onTab={handleTab}
          tab={tab}
          onOpenFailures={() => setScreen({ name: "admin-fallas" })}
          onOpenMaterials={() => setScreen({ name: "admin-materiales" })}
          onOpenApoyos={() => setScreen({ name: "admin-apoyos" })}
          onViewMyReports={() => setScreen({ name: "admin-mis-reportes" })}
          onNewReport={(cat) => setScreen({ name: "nueva", preCategory: cat, returnTo: "admin" })}
          onCancelReport={(id) => void handleCancelReportByAdmin(id)}
          onOpenNotices={handleOpenNotices}
        />
      )}
    </Shell>
  );
}
