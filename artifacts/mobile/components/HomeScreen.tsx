import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { api, type CycleWithRule, type InjectionEvent, type JournalEntry } from '@/services/api';
import { getCycleColor } from '@/constants/colors';
import { summarizeTracking, trackingWindow } from '@/services/trackingSummary';
type Snapshot = { cycles: CycleWithRule[]; events: InjectionEvent[]; entries: JournalEntry[] };
type Colors = ReturnType<typeof useColors>;
const cycleName = (c: CycleWithRule) => c.cycleName || c.customCompoundName || c.catalogName || 'Untitled cycle';
const eventName = (e: InjectionEvent) => e.cycleName || e.customCompoundName || 'Scheduled entry';
const dateLabel = (value: string) => new Date(value).toLocaleDateString(undefined, {month:'short',day:'numeric'});
const statusLabel = (status: string) => status === 'completed' ? 'Logged' : status === 'missed' ? 'Not logged' : status === 'skipped' ? 'Skipped' : 'Scheduled';

export default function HomeScreen() {
  const colors = useColors(), s = makeStyles(colors), router = useRouter(), insets = useSafeAreaInsets();
  const [snapshot,setSnapshot] = useState<Snapshot|null>(null);
  const [error,setError] = useState(false);
  const [loading,setLoading] = useState(true);
  const [refreshKey,setRefreshKey] = useState(0);
  const [now,setNow] = useState(()=>new Date());
  useFocusEffect(useCallback(()=>{
    let active = true;
    const current = new Date(), {start,end} = trackingWindow(current);
    setNow(current); setLoading(true); setError(false);
    Promise.all([api.cycles.list(),api.injectionEvents.list({from:start.toISOString(),to:end.toISOString()}),api.journal.list()])
      .then(([cycles,events,journal])=>{if(active)setSnapshot({cycles:cycles.cycles,events:events.events,entries:journal.entries});})
      .catch(()=>{if(active)setError(true);}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[refreshKey]));
  const refresh = ()=>setRefreshKey(k=>k+1);
  const activeCycles = (snapshot?.cycles??[]).filter(c=>c.status==='active');
  const pausedCycles = (snapshot?.cycles??[]).filter(c=>c.status==='paused');
  const summary = summarizeTracking(snapshot?.events??[],now);
  const recent = [...(snapshot?.entries??[])].sort((a,b)=>Date.parse(b.entryDate)-Date.parse(a.entryDate)).slice(0,3);
  const calendar = ()=>router.push('/calendar');
  const journal = ()=>router.push('/journal');
  const renderEvent = (e:InjectionEvent,showDate=false)=>(
    <TouchableOpacity key={e.id} style={s.row} onPress={calendar} accessibilityRole="button" accessibilityLabel={eventName(e)+', '+statusLabel(e.status)}>
      <View style={[s.dot,{backgroundColor:getCycleColor(e.cycleColor)}]}/>
      <View style={s.grow}><Text numberOfLines={1} style={s.rowTitle}>{eventName(e)}</Text>
        <Text style={s.muted}>{showDate?dateLabel(e.scheduledAt)+' · ':''}{new Date(e.scheduledAt).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}</Text></View>
      <Text style={[s.status,{color:e.status==='completed'?colors.success:colors.mutedForeground}]}>{statusLabel(e.status)}</Text>
      <Feather name="chevron-right" size={16} color={colors.mutedForeground}/>
    </TouchableOpacity>
  );
  return <View style={[s.screen,{paddingTop:Platform.OS==='web'?67:insets.top}]}>
    <ScrollView contentContainerStyle={[s.content,{paddingBottom:96+insets.bottom}]} refreshControl={<RefreshControl refreshing={loading&&snapshot!==null} onRefresh={refresh} tintColor={colors.primary}/>} showsVerticalScrollIndicator={false}>
      <View style={s.header}>
        <View style={s.grow}><Text style={s.eyebrow}>YOUR PERSONAL LOG</Text><Text style={s.title}>PepTrack</Text>
          <Text style={s.muted}>{now.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</Text></View>
        <TouchableOpacity style={s.icon} onPress={()=>router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings"><Feather name="settings" size={23} color={colors.foreground}/></TouchableOpacity>
        <TouchableOpacity style={s.icon} onPress={refresh} disabled={loading} accessibilityRole="button" accessibilityLabel="Refresh records"><Feather name="refresh-cw" size={20} color={colors.foreground}/></TouchableOpacity>
      </View>
      <View style={s.hero}><Text style={s.eyebrow}>TRACK YOUR OWN RECORDS</Text><Text style={s.heroTitle}>Your routine, organized.</Text>
        <Text style={s.muted}>Keep a personal history of your existing schedule and observations. PepTrack does not recommend a dose or treatment.</Text>
        <TouchableOpacity style={s.primary} onPress={()=>router.push('/add-cycle')} accessibilityRole="button"><Feather name="plus" size={20} color={colors.primaryForeground}/><Text style={s.primaryLabel}>Add tracking cycle</Text></TouchableOpacity></View>
      {error&&<TouchableOpacity style={s.card} onPress={refresh} accessibilityRole="button"><Text style={[s.rowTitle,{color:colors.destructive}]}>Couldn't refresh your records</Text><Text style={s.muted}>{snapshot?'Showing the last loaded records. Tap to retry.':'Check your connection and tap to retry.'}</Text></TouchableOpacity>}
      {loading&&!snapshot&&<ActivityIndicator size="large" color={colors.primary}/>}
      {snapshot&&<>
        <View style={s.stats}>
          <View style={[s.card,s.stat]}><Text style={s.metric}>{activeCycles.length}</Text><Text style={s.muted}>Active cycles</Text></View>
          <View style={[s.card,s.stat]}><Text style={s.metric}>{summary.completed}/{summary.today.length}</Text><Text style={s.muted}>Logged today</Text></View>
          <View style={[s.card,s.stat]}><Text style={s.metric}>{summary.upcoming.length}</Text><Text style={s.muted}>Next 7 days</Text></View>
        </View>
        <View style={s.sectionHeader}><Text style={s.sectionTitle}>Today's log</Text><TouchableOpacity onPress={calendar} accessibilityRole="button"><Text style={s.link}>Calendar</Text></TouchableOpacity></View>
        <View style={s.card}>{summary.today.length?summary.today.map(e=>renderEvent(e)):<Text style={s.muted}>No entries scheduled today.</Text>}</View>
        <Text style={s.sectionTitle}>Your cycles</Text>
        <View style={s.card}>{activeCycles.length+pausedCycles.length?[...activeCycles,...pausedCycles].map(c=>
          <TouchableOpacity key={c.id} style={s.row} onPress={()=>router.push({pathname:'/cycle/[id]',params:{id:c.id}})} accessibilityRole="button">
            <View style={[s.dot,{backgroundColor:getCycleColor(c.color)}]}/><View style={s.grow}><Text style={s.rowTitle} numberOfLines={1}>{cycleName(c)}</Text><Text style={s.muted}>{c.status==='paused'?'Paused':'Active'} · {c.startDate}</Text></View><Feather name="chevron-right" size={19} color={colors.mutedForeground}/>
          </TouchableOpacity>):<Text style={s.muted}>No active or paused cycles. Add one to start your own log.</Text>}</View>
        <View style={s.sectionHeader}><Text style={s.sectionTitle}>Upcoming</Text><TouchableOpacity onPress={calendar} accessibilityRole="button"><Text style={s.link}>View all</Text></TouchableOpacity></View>
        <View style={s.card}>{summary.upcoming.length?summary.upcoming.slice(0,4).map(e=>renderEvent(e,true)):<Text style={s.muted}>No upcoming entries in the next seven days.</Text>}</View>
        <View style={s.sectionHeader}><Text style={s.sectionTitle}>Recent journal</Text><TouchableOpacity onPress={journal} accessibilityRole="button"><Text style={s.link}>Open journal</Text></TouchableOpacity></View>
        <View style={s.card}>{recent.length?recent.map(entry=>
          <TouchableOpacity style={s.row} key={entry.id} onPress={journal} accessibilityRole="button"><Feather name="file-text" size={19} color={colors.primary}/><View style={s.grow}><Text style={s.rowTitle} numberOfLines={2}>{entry.body?.trim()||'Journal entry'}</Text><Text style={s.muted}>{dateLabel(entry.entryDate)}</Text></View><Feather name="chevron-right" size={16} color={colors.mutedForeground}/></TouchableOpacity>
        ):<Text style={s.muted}>Your observations will appear here.</Text>}</View>
      </>}
      <Text style={s.footer}>Personal record keeping only. Follow your qualified healthcare professional's instructions.</Text>
    </ScrollView>
  </View>;
}
const makeStyles=(c:Colors)=>StyleSheet.create({
  screen:{flex:1,backgroundColor:c.background},content:{padding:20,gap:16,width:'100%',maxWidth:720,alignSelf:'center'},
  header:{flexDirection:'row',alignItems:'center',gap:10},grow:{flex:1,minWidth:0},
  title:{fontFamily:'Inter_700Bold',fontSize:34,color:c.foreground,marginVertical:3},
  eyebrow:{fontFamily:'Inter_600SemiBold',fontSize:11,letterSpacing:1.4,color:c.accent},
  muted:{fontFamily:'Inter_400Regular',color:c.mutedForeground,fontSize:13,lineHeight:19},
  icon:{borderWidth:1,borderColor:c.border,borderRadius:12,backgroundColor:c.card,width:44,height:44,alignItems:'center',justifyContent:'center'},
  hero:{borderWidth:1,borderColor:c.border,borderLeftWidth:4,borderLeftColor:c.primary,borderRadius:c.radius,backgroundColor:c.card,padding:18,gap:10},
  heroTitle:{color:c.foreground,fontFamily:'Inter_700Bold',fontSize:24,lineHeight:29},
  primary:{flexDirection:'row',gap:8,backgroundColor:c.primary,borderRadius:10,minHeight:48,justifyContent:'center',alignItems:'center',paddingHorizontal:12},
  primaryLabel:{fontFamily:'Inter_600SemiBold',fontSize:15,color:c.primaryForeground},
  stats:{flexDirection:'row',gap:8},stat:{flex:1,padding:12},card:{backgroundColor:c.card,borderColor:c.border,borderWidth:1,borderRadius:c.radius,padding:14,gap:6},
  metric:{fontFamily:'Inter_700Bold',fontSize:23,color:c.foreground},sectionHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginTop:3},
  sectionTitle:{fontFamily:'Inter_600SemiBold',color:c.foreground,fontSize:18},link:{fontFamily:'Inter_600SemiBold',color:c.accent,fontSize:14,paddingVertical:8},
  row:{flexDirection:'row',alignItems:'center',gap:10,minHeight:48,paddingVertical:7},dot:{width:9,height:9,borderRadius:5},
  rowTitle:{fontFamily:'Inter_600SemiBold',fontSize:14,color:c.foreground},status:{fontFamily:'Inter_500Medium',fontSize:12},
  footer:{fontFamily:'Inter_400Regular',textAlign:'center',color:c.mutedForeground,fontSize:12,lineHeight:18,paddingHorizontal:8}
});
