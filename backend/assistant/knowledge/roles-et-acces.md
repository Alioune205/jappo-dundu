---
title: Rôles et accès dans Jappo Dundu
source: Règles d'accès de la plateforme (security/roles.py, ROLES_ET_ACCES.md)
audience: tous
domain: general
---

## Les rôles
- Administrateur général : vue nationale de tous les domaines, en lecture et en gestion.
- Administrateur des lits : les lits de son établissement.
- Administrateur du sang : les demandes et stocks de son établissement ; un centre de transfusion couvre sa région.
- Régulation des ambulances : les véhicules et missions de son service et de sa région.
- Ambulancier : son véhicule et ses missions, sur l'application mobile.
- Donneur : son profil, ses dons et les demandes compatibles, sur l'application mobile.

## Interface web ou application mobile
Les administrateurs et la régulation utilisent l'interface web. Les ambulanciers et les donneurs utilisent l'application mobile.

## Ce que voit l'assistant Jappo IA
L'assistant n'accorde jamais plus de droits que le tableau de bord : il ne lit que les données du périmètre de l'utilisateur connecté. Il est en lecture seule : il ne crée, ne modifie et ne supprime rien.

## Obtenir un accès
Un établissement qui veut rejoindre la plateforme dépose une demande d'adhésion ; l'administrateur général la valide et crée les comptes. Un compte se rattache à un établissement pour tous les rôles sauf administrateur général et donneur.
