import React from 'react';
import {createBottomTabNavigator} from '@react-navigation/bottom-tabs';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {Folder, Home, Settings, Wrench} from 'lucide-react-native';
import {useAppTheme} from '../hooks/useAppTheme';
import type {MainTabParamList, RootStackParamList} from './types';
import {HomeScreen} from '../screens/HomeScreen';
import {FilesScreen} from '../screens/FilesScreen';
import {ToolsScreen} from '../screens/ToolsScreen';
import {SettingsScreen} from '../screens/SettingsScreen';
import {ReaderScreen} from '../screens/ReaderScreen';
import {VaultScreen} from '../screens/VaultScreen';
import {FormatRegistryScreen} from '../screens/FormatRegistryScreen';
import {ToolRunnerScreen} from '../screens/ToolRunnerScreen';

const Tab = createBottomTabNavigator<MainTabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

function HomeIcon({color, size}: {color: string; size: number}) {
  return <Home size={size} color={color} />;
}
function FilesIcon({color, size}: {color: string; size: number}) {
  return <Folder size={size} color={color} />;
}
function ToolsIcon({color, size}: {color: string; size: number}) {
  return <Wrench size={size} color={color} />;
}
function SettingsIcon({color, size}: {color: string; size: number}) {
  return <Settings size={size} color={color} />;
}

function MainTabs(): React.JSX.Element {
  const theme = useAppTheme();

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: theme.colors.tabBarBg,
          borderTopColor: theme.colors.border,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarActiveTintColor: theme.colors.tabBarActive,
        tabBarInactiveTintColor: theme.colors.tabBarInactive,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}>
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarLabel: 'Home',
          tabBarIcon: HomeIcon,
        }}
      />
      <Tab.Screen
        name="Files"
        component={FilesScreen}
        options={{
          tabBarLabel: 'Files',
          tabBarIcon: FilesIcon,
        }}
      />
      <Tab.Screen
        name="Tools"
        component={ToolsScreen}
        options={{
          tabBarLabel: 'Tools',
          tabBarIcon: ToolsIcon,
        }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{
          tabBarLabel: 'Settings',
          tabBarIcon: SettingsIcon,
        }}
      />
    </Tab.Navigator>
  );
}

export function AppNavigator(): React.JSX.Element {
  return (
    <Stack.Navigator screenOptions={{headerShown: false}}>
      <Stack.Screen name="MainTabs" component={MainTabs} />
      <Stack.Screen name="Reader" component={ReaderScreen} />
      <Stack.Screen name="Vault" component={VaultScreen} />
      <Stack.Screen name="FormatRegistry" component={FormatRegistryScreen} />
      <Stack.Screen name="ToolRunner" component={ToolRunnerScreen} />
    </Stack.Navigator>
  );
}
